"""Form tools: the Writer fills in a form a person has open (#433).

A form tool is not the game master's: it runs in the page, on the form's own state, and the page answers.
It is the one exception to "the Writer holds the author role's tools and nothing else", and it is narrow:

- the Studio takes from a request only the tools named in ``FORM_TOOLS``, and only for a turn that comes from a form;
- on such a turn, as on every turn that is not the Studio page's (``page.DRAFTS_ON``), the Writer holds only the
  tools that look (``LOOKING``, ``tools_for``): it fills the form, the person saves;
- a form tool changes neither the store nor the game. What it sets is checked by the page with the rules a typed
  value goes through and by the service's check that saves nothing, and the save is checked in full again.

The round trip spans two requests, so a turn outlives the request that started it::

    request 1   the Writer calls set_fields → the call is streamed → the stream ends with "tool-calls"
                (the turn's task waits in ``PageTools.ask``; the turn is parked, with a time limit)
    the page    runs the tool on the form, and posts the conversation again with the tool's answer
    request 2   ``PageTools.answer`` wakes the waiting call → the same turn goes on in this request's stream

A restart of the Studio between the two loses that turn and nothing else: the form is in the browser.
"""

import asyncio
import contextlib
import json
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import timedelta
from typing import Any, cast

from pydantic import BaseModel, Field, JsonValue
from strands.tools.tools import PythonAgentTool
from strands.types.events import ToolResultEvent
from strands.types.tools import AgentTool, ToolGenerator, ToolResult, ToolSpec, ToolUse

# The tools a page may offer the Writer. A request that offers any other name is refused.
# set_fields: the fields of any form. set_story: a playable story's quests and steps, whole
# (apps/web/src/lib/story-tools.ts). suggest_field: one value shown beside one field, which sets nothing
# (apps/web/src/lib/suggest.ts). The others: the rows of an arc's form (apps/web/src/lib/arc-tools.ts).
FORM_TOOLS = frozenset(
    {
        "set_fields",
        "add_phase",
        "change_phase",
        "remove_phase",
        "add_world_change",
        "change_world_change",
        "remove_world_change",
        "set_rewards",
        "set_arc_plan",
        "set_story",
        "suggest_field",
    }
)
# The game master's tools the Writer does not hold on a form's turn: nothing it does there saves.
# What a turn holds when it may not save (#481): every turn but the Studio page's, a form's turn included. Of the
# author role's tools (drivers/swg-source/roles.ts), those that only look; of those that also write, only the actions
# that look (an action left out is the tool's default, which is a read where "" is listed). A tool not named here
# is withheld, draft first: a tool added to the role later is withheld until it is listed here as one that looks.
LOOKING: Mapping[str, frozenset[str] | None] = {
    "guide": None,
    "approval": None,
    "online": None,
    "situation": None,
    "inspect": None,
    "lore": None,
    "catalog": None,
    "find": None,
    "read": None,
    "resources": None,
    "arc": frozenset({"list", "read", "roadmap"}),
    "story": frozenset({"read", "list", "brief"}),
    "news": frozenset({"", "read"}),
}
# The kind a form names when it holds a headline of the news, not a lore entry.
NEWS_FORM = "news"
# How long a conversation a form's box kept to itself is kept after its last ask (#480): it was the box's working
# memory, not a conversation a person opened (ONLY_FORM_ASKS in db.py). No box makes one any more: an ask from a
# form is a turn of the person's one conversation (#481), which is theirs and is never removed for its age.
FORM_ASK_KEPT = timedelta(days=1)
# How long a parked turn waits for the page's answer before it is ended and stored.
FORM_WAIT_S = 120.0
# The most of one field of the form the Writer is shown, and of one answer of a form tool. The page cuts a long
# text itself; an arc's phases with their rows are one field, and its details are kept up to 8000 characters.
FIELD_SHOWN_MAX = 10000
ANSWER_MAX = 14000


class OfferedTool(BaseModel):
    """One tool of the ``tools`` record assistant-ui posts: its description and the JSON Schema of its arguments."""

    description: str = Field(default="", max_length=4000)
    parameters: dict[str, JsonValue] = Field(default_factory=dict[str, JsonValue])


class FormState(BaseModel):
    """The form a turn comes from: what kind of entry it holds, and its fields as they are now."""

    kind: str = Field(
        pattern=r"^[a-z_]{2,40}$",
        description="The kind of entry the form holds: a kind of lore entry such as theme, or news for a headline.",
    )
    entry: str | None = Field(
        default=None,
        pattern=r"^[a-z0-9][a-z0-9_-]{0,79}$",
        description="The id of the entry the form changes, when it is a saved one. Without it: a new entry.",
    )
    fields: dict[str, str] = Field(default_factory=dict[str, str], description="The fields the form tools can set.")

    def what(self) -> str:
        """What the form is for, in words: the person's side of the turn."""
        if self.kind == NEWS_FORM:
            return (
                "The person has the News page's form for a headline open and describes what the headline should"
                " say. Nothing is published by you: they read the headline and publish it"
            )
        if self.entry:
            return (
                f"The person has the form of the lore entry {self.entry} open, of kind {self.kind}, and describes"
                " what should change in it. It is a saved entry: change only what they ask for, and leave the rest"
                " as it is. A save of theirs makes a new version"
            )
        return f"The person has a form open for a new lore entry of kind {self.kind} and describes what they want in it"

    def lines(self) -> list[str]:
        """The fields as the Writer reads them: one line each, cut where a text runs long."""
        return [
            f"- {name}: {value[:FIELD_SHOWN_MAX] if value.strip() else '(empty)'}"
            for name, value in list(self.fields.items())[:20]
            if len(name) <= 40
        ]


@dataclass(frozen=True, slots=True)
class PageAnswer:
    """What the page answered to one call of a form tool."""

    text: str
    is_error: bool = False


class FormToolRefused(ValueError):
    """The request offers a tool the Studio does not take from a page."""


def offered(tools: Mapping[str, OfferedTool], form: FormState | None) -> dict[str, OfferedTool]:
    """The form tools of a request. Raises FormToolRefused for a name not on the list, or a tool with no form."""
    if not tools:
        return {}
    unknown = sorted(set(tools) - FORM_TOOLS)
    if unknown:
        raise FormToolRefused(
            f"{', '.join(unknown)}: not a tool a page may give the Writer. The form tools are: "
            f"{', '.join(sorted(FORM_TOOLS))}."
        )
    if form is None:
        raise FormToolRefused("form tools are for a turn that comes from a form: the request names no form.")
    return dict(tools)


def answer_text(value: object) -> str:
    """A tool's answer as the Writer reads it: its words, or its fields as JSON."""
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    return text[:ANSWER_MAX]


class PageTools:
    """One turn's form tools: what the page offered, the calls that wait for it, and the answers it posted."""

    def __init__(
        self,
        tools: Mapping[str, OfferedTool],
        form: FormState,
        on_wait: Callable[[str], None] | None = None,
    ) -> None:
        self.tools = dict(tools)
        self.form = form
        self._on_wait = on_wait
        self._waiting: dict[str, asyncio.Future[PageAnswer]] = {}
        self._answers: dict[str, PageAnswer] = {}

    @property
    def names(self) -> frozenset[str]:
        return frozenset(self.tools)

    def answered(self, call_id: str) -> bool:
        return call_id in self._answers

    def waits(self) -> bool:
        """Is a call waiting for the page now?"""
        return any(not future.done() for future in self._waiting.values())

    async def ask(self, call_id: str) -> PageAnswer:
        """Wait for the page's answer to one call. The turn's owner ends the wait when it runs too long."""
        kept = self._answers.get(call_id)
        if kept is not None:
            return kept
        future: asyncio.Future[PageAnswer] = asyncio.get_running_loop().create_future()
        self._waiting[call_id] = future
        if self._on_wait is not None:
            self._on_wait(call_id)
        try:
            return await future
        finally:
            self._waiting.pop(call_id, None)

    def answer(self, call_id: str, answer: PageAnswer) -> None:
        """The page's answer to one call: kept, and handed to the call if it waits already."""
        self._answers[call_id] = answer
        future = self._waiting.get(call_id)
        if future is not None and not future.done():
            future.set_result(answer)


@dataclass(frozen=True, slots=True)
class Waiting:
    """A call of a form tool waits for the page: the stream ends here, and the page posts again."""

    call_id: str


@dataclass(frozen=True, slots=True)
class Failed:
    """The turn stopped on an error, in words for the person."""

    problem: str


@dataclass(frozen=True, slots=True)
class Ended:
    """The turn is over and stored."""


class FormTurn:
    """A turn that comes from a form: it runs in a task of its own, because it outlives the request that began it.

    ``frames`` is what the turn did, in order, for the request that serves it now. A turn that waits for the page
    longer than ``wait_s`` is cancelled; it is stored like any other.
    """

    def __init__(self, tools: Mapping[str, OfferedTool], form: FormState, wait_s: float = FORM_WAIT_S) -> None:
        self.frames: asyncio.Queue[object] = asyncio.Queue()
        self.page = PageTools(tools, form, self._waits)
        self.task: asyncio.Task[None] | None = None
        # the game master's tool calls not yet shown: one is streamed with its result, never before it
        self.held: dict[str, Any] = {}
        # the form tool calls of this turn: only their answers are taken from the page
        self.calls: set[str] = set()
        self.serving = False
        self.timed_out = False
        self.waited = 0.0
        self.wait_s = wait_s
        self._timer: asyncio.TimerHandle | None = None
        self._since = 0.0

    def _waits(self, call_id: str) -> None:
        self.frames.put_nowait(Waiting(call_id))
        if self._timer is None:
            self._since = time.monotonic()
            self._timer = asyncio.get_running_loop().call_later(self.wait_s, self._give_up)

    def _give_up(self) -> None:
        self.timed_out = True
        self._rest()
        if self.task is not None:
            self.task.cancel()

    def _rest(self) -> None:
        if self._timer is not None:
            self._timer.cancel()
            self._timer = None
            self.waited += time.monotonic() - self._since

    def answer(self, call_id: str, answer: PageAnswer) -> bool:
        """The page's answer to one of this turn's calls. False for a call that is not this turn's."""
        if call_id not in self.calls:
            return False
        self.page.answer(call_id, answer)
        if not self.page.waits():
            self._rest()
        return True

    async def stop(self) -> None:
        """End the turn now (the person asked again, or the Studio stops). It stores itself as it ends."""
        self._rest()
        if self.task is not None and not self.task.done():
            self.task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self.task


def page_tool(name: str, spec: OfferedTool, page: PageTools) -> PythonAgentTool:
    """A form tool as Strands holds it: calling it waits for the page, which runs it on the form."""

    async def call(tool_use: ToolUse, **_: Any) -> ToolResult:  # noqa: ANN401 - Strands passes its invocation state
        call_id = str(tool_use["toolUseId"])
        answer = await page.ask(call_id)
        return {
            "toolUseId": call_id,
            "status": "error" if answer.is_error else "success",
            "content": [{"text": answer.text}],
        }

    return PythonAgentTool(
        name,
        {
            "name": name,
            "description": spec.description or f"Changes the form the person has open ({name}).",
            "inputSchema": {"json": dict(spec.parameters) or {"type": "object", "properties": {}}},
        },
        call,
    )


class Looking(AgentTool):
    """One of the game master's tools that also writes, held so that only its actions that look can be called."""

    def __init__(self, tool: AgentTool, actions: frozenset[str]) -> None:
        super().__init__()
        self._tool = tool
        self._actions = actions

    @property
    def tool_name(self) -> str:
        return self._tool.tool_name

    @property
    def tool_type(self) -> str:
        return self._tool.tool_type

    @property
    def tool_spec(self) -> ToolSpec:
        spec = dict(self._tool.tool_spec)
        named = sorted(action for action in self._actions if action)
        spec["description"] = f"{spec.get('description', '')}\nOn this turn only these actions: {', '.join(named)}."
        schema = spec.get("inputSchema")
        inner = schema.get("json") if isinstance(schema, dict) else None
        action = inner.get("properties", {}).get("action") if isinstance(inner, dict) else None
        if isinstance(inner, dict) and isinstance(action, dict) and isinstance(action.get("enum"), list):
            narrowed = {**action, "enum": [value for value in action["enum"] if value in self._actions]}
            spec["inputSchema"] = {"json": {**inner, "properties": {**inner["properties"], "action": narrowed}}}
        return cast("ToolSpec", spec)

    async def stream(self, tool_use: ToolUse, invocation_state: dict[str, Any], **kwargs: Any) -> ToolGenerator:  # noqa: ANN401 - as Strands' AgentTool
        args = tool_use.get("input")
        action = str(args.get("action", "")) if isinstance(args, dict) else ""
        if action not in self._actions:
            named = ", ".join(sorted(action for action in self._actions if action))
            yield ToolResultEvent(
                {
                    "toolUseId": tool_use["toolUseId"],
                    "status": "error",
                    "content": [
                        {
                            "text": f"error: {self.tool_name} action={action or '(none)'} is not offered on this"
                            f" turn: here you only look ({named}). Nothing was done."
                        }
                    ],
                }
            )
            return
        async for event in self._tool.stream(tool_use, invocation_state, **kwargs):
            yield event


def looking(tool: Any) -> Any | None:  # noqa: ANN401 - a Strands tool of any kind
    """The tool as a turn that may not save holds it: whole, held to its actions that look, or not at all."""
    name = str(getattr(tool, "tool_name", ""))
    if name not in LOOKING:
        return None
    actions = LOOKING[name]
    return tool if actions is None else Looking(tool, actions)


def tools_for(service_tools: Sequence[Any], page: PageTools | None, *, saves: bool = False) -> list[Any]:
    """The tools of one turn. ``saves``: the turn is the Studio page's, and holds the game master's tools as they are.

    Any other turn (from the panel on any page, a form's turn) holds only what looks (``LOOKING``), and a form's turn
    also the form tools: the agent saves nothing and approves nothing from the panel (#481).
    """
    if saves and page is None:
        return list(service_tools)
    held = [kept for tool in service_tools if (kept := looking(tool)) is not None]
    if page is None:
        return held
    return [*held, *(page_tool(name, spec, page) for name, spec in page.tools.items())]


# The form tool of a turn that suggests: the person pressed Suggest beside one field, and the page offers this alone.
SUGGEST_TOOL = "suggest_field"


def suggests(page: PageTools) -> bool:
    """Is this a turn that only suggests a value for one field? The page offers suggest_field and no tool that sets."""
    return page.names == {SUGGEST_TOOL}


def suggest_rules(page: PageTools) -> str:
    """What the Writer is told on a turn that suggests: it sets nothing, the person presses Use."""
    return "\n".join(
        [
            "THIS TURN COMES FROM A FORM (written by the service; where the instructions above say to save a draft,"
            " this comes first)",
            f"- {page.form.what()}. They asked you to suggest a value for one field of it. Suggest it with"
            f" {SUGGEST_TOOL}: it sets nothing in the form, it shows your value beside the field, and the person"
            " presses Use or Dismiss. You hold no tool that sets a field or saves on this turn.",
            "- One value, your best one, fit for the rest of the form as it is below. Where the field takes a name of"
            " the game, look it up first, as always. Never invent a name.",
            f"- {SUGGEST_TOOL} answers that the value is shown, or with what was refused and why. A refused value is"
            " not shown: fix it and suggest again.",
            "- End with one sentence: what you suggested, or why you could not.",
            "THE FORM AS IT IS NOW",
            *(page.form.lines() or ["- (nothing in it yet)"]),
        ]
    )


# Written by the service after the job's instructions on a form's turn, and not editable: what the turn is for.
def form_rules(page: PageTools) -> str:
    if suggests(page):
        return suggest_rules(page)
    return "\n".join(
        [
            "THIS TURN COMES FROM A FORM (written by the service; where the instructions above say to save a draft,"
            " this comes first)",
            f"- {page.form.what()}. Fill the form in for them with the form tools: "
            + ", ".join(sorted(page.names))
            + ". You hold no tool that saves on this turn: the person reads the form, edits it and saves it.",
            "- Look up what you need in the game and the lore first, as always. Never invent a name.",
            "- A form tool answers with the form read back, or with what was refused and why. A refused value is not"
            " in the form: fix it and set it again.",
            "- A row of the form (a phase, a world change) is named by its number in the form read back: 1 is the"
            " first. The numbers move when a row is added before another or removed: read them from the newest answer.",
            "- Set only what the person asked for; leave the other fields as they are.",
            "- End with one or two sentences: what you set, and what you could not.",
            "THE FORM AS IT IS NOW",
            *(page.form.lines() or ["- (nothing in it yet)"]),
        ]
    )


# A form's turn that ends on a tool call says nothing to the person: the Writer is asked once for its closing words.
FORM_CLOSING = (
    "You have not told the person anything since your last tool call. Say in one or two sentences what you set in"
    " the form, and what was refused or could not be done. Call no tool."
)
SUGGEST_CLOSING = (
    "You have not told the person anything since your last tool call. Say in one sentence what you suggested, or"
    " why you could not. Call no tool."
)


def form_closing(page: PageTools) -> str:
    """What the Writer is asked when a form's turn ended on a tool call with no words for the person."""
    return SUGGEST_CLOSING if suggests(page) else FORM_CLOSING
