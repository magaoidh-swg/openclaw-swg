"""What the models cost: the tokens of every model call this service makes, and what they are worth.

A row is kept for each run of a job (a turn of the authoring agent, a character's one line, a
"try it" from the Settings page): which model, how many requests the run made of it, the tokens
in and out, how long it took, and whether it worked. Never a prompt and never a reply.

The numbers are what Strands counted for the run (``Agent.event_loop_metrics.accumulated_usage``,
the same object an ``AgentResult`` carries as ``metrics``). The cost is tokens times the price in
:data:`PRICES`, and it is an estimate: the provider's bill is the truth.
"""

from collections.abc import Mapping, Sequence
from datetime import date
from typing import Literal, cast

from pydantic import BaseModel

MILLION = 1_000_000
# How many failures in a row of one job are worth a warning on the Now page.
FAILURES_IN_A_ROW = 3


class Tokens(BaseModel):
    """What one run used. ``input`` is the input that was not read from or written to a cache."""

    requests: int = 0
    input: int = 0
    output: int = 0
    # None: the provider did not report it (it has no cache, or does not say).
    cache_read: int | None = None
    cache_write: int | None = None


def tokens_of(usage: Mapping[str, object], requests: int = 0) -> Tokens:
    """Strands' usage of a run as tokens that can be priced.

    Providers differ on whether ``inputTokens`` includes the cached ones (Strands says so on its
    ``Usage`` type): when input and output add up to the total, they are included, and are taken
    out here so that no token is counted, or paid for, twice.
    """

    def number(key: str) -> int | None:
        value = usage.get(key)
        return max(0, int(value)) if isinstance(value, int | float) else None

    read, write = number("cacheReadInputTokens"), number("cacheWriteInputTokens")
    given, output = number("inputTokens") or 0, number("outputTokens") or 0
    total = number("totalTokens")
    cached = (read or 0) + (write or 0)
    if cached and total is not None and given + output == total:
        given = max(0, given - cached)
    return Tokens(requests=max(0, requests), input=given, output=output, cache_read=read, cache_write=write)


def tokens_from(metrics: object) -> Tokens:
    """The tokens of a Strands agent's run, from its metrics. Nothing known: all zero."""
    usage: object = getattr(metrics, "accumulated_usage", None)
    cycles: object = getattr(metrics, "cycle_count", 0)
    if not isinstance(usage, Mapping):
        return Tokens()
    return tokens_of(cast("Mapping[str, object]", usage), cycles if isinstance(cycles, int) else 0)


class Price(BaseModel):
    """US dollars for a million tokens."""

    input: float
    output: float
    # A million tokens read from the cache, and written to it. None: the general rule below.
    cache_read: float | None = None
    cache_write: float | None = None
    note: str = ""


# The day the list below was written. A price changes without this file knowing: check the provider's own page.
PRICES_WRITTEN = date(2026, 12, 17)
PRICES_SOURCE = (
    "Anthropic's pricing page (platform.claude.com/docs/en/about-claude/pricing, the first-party API's standard"
    " rates) and xAI's models page (docs.grok.com/docs/models), both read on 2026-12-17"
)

# Where a model has no cache price of its own in the list: a read costs a tenth of the input
# price, a write a quarter more than it (the five-minute cache). Both are the provider's general
# rule for prompt caching, not a price list entry, which is one more reason the cost is an estimate.
CACHE_READ_SHARE = 0.1
CACHE_WRITE_SHARE = 1.25

FREE = Price(input=0, output=0, cache_read=0, cache_write=0, note="A model on your own machine: no price per token.")

GROK_LONG = (
    "For prompts under 200,000 tokens. A prompt of 200,000 tokens or more costs twice as much for the whole request,"
    " which is not counted."
)

# By provider, then by model family: the id a model is chosen by, without a date at its end.
# Only what is known for certain is here. A model that is missing is "unknown", never a guess.
PRICES: dict[str, dict[str, Price]] = {
    "anthropic": {
        "claude-fable-5-2": Price(input=8, output=40, cache_read=0.20),
        "claude-mythos-5-2": Price(input=8, output=40, cache_read=0.20),
        # a cache hit on Fable 5.1 and Mythos 5.1 is a fortieth of the input, as on 5.2 (the page's footnote)
        "claude-fable-5-1": Price(input=10, output=50, cache_read=0.25),
        "claude-mythos-5-1": Price(input=10, output=50, cache_read=0.25),
        "claude-fable-5": Price(input=10, output=50),
        "claude-mythos-5": Price(input=10, output=50),
        "claude-opus-5-5": Price(input=4, output=20, cache_read=0.20),
        "claude-opus-5": Price(input=5, output=25),
        "claude-opus-4-8": Price(input=5, output=25),
        "claude-opus-4-7": Price(input=5, output=25),
        "claude-opus-4-6": Price(input=5, output=25),
        "claude-opus-4-5": Price(input=5, output=25),
        "claude-sonnet-5-5": Price(input=2, output=10, cache_read=0.10),
        "claude-sonnet-5": Price(input=2, output=10),
        "claude-sonnet-4-6": Price(input=3, output=15),
        "claude-haiku-5-5": Price(
            input=0.10,
            output=0.50,
            note="For prompts up to 100,000 tokens. A longer prompt costs five times as much, which is not counted.",
        ),
        "claude-haiku-4-5": Price(input=1, output=5),
    },
    # xAI's page lists input and cached input only: a token not read from the cache is input, so a
    # write costs the input price. Each price is for a prompt under 200,000 tokens.
    "xai": {
        "grok-4.7": Price(input=2.00, output=6.00, cache_read=0.50, cache_write=2.00, note=GROK_LONG),
        "grok-4.6": Price(input=2.00, output=6.00, cache_read=0.50, cache_write=2.00, note=GROK_LONG),
        "grok-4.5": Price(input=2.00, output=6.00, cache_read=0.30, cache_write=2.00, note=GROK_LONG),
        "grok-4.3": Price(input=1.25, output=2.50, cache_read=0.20, cache_write=1.25, note=GROK_LONG),
        "grok-4.20-multi-agent-0309": Price(input=1.25, output=2.50, cache_read=0.20, cache_write=1.25, note=GROK_LONG),
        "grok-4.20-0309-reasoning": Price(input=1.25, output=2.50, cache_read=0.20, cache_write=1.25, note=GROK_LONG),
        "grok-4.20-0309-non-reasoning": Price(
            input=1.25, output=2.50, cache_read=0.20, cache_write=1.25, note=GROK_LONG
        ),
    },
    # No price is written for these: their lists were not read, and a wrong price is worse than none.
    # Their tokens are counted; their cost is shown as unknown.
    "openai": {},
    # Another OpenAI-compatible server may be a paid service or a machine of your own: not known.
    "compatible": {},
}
# Providers whose models run on the owner's machine.
LOCAL: frozenset[str] = frozenset({"ollama"})

UNKNOWN_WHY: dict[str, str] = {
    "openai": "No OpenAI price is in this application's list yet.",
    "xai": "This xAI model is not in this application's price list.",
    "compatible": "An OpenAI-compatible server may be free or paid: this application cannot tell.",
    "anthropic": "This Claude model is not in this application's price list.",
}

DATE_SUFFIX = 8


def price_of(provider: str, model: str) -> Price | None:
    """The price of a model, or None when it is not known. A local model costs nothing."""
    if provider in LOCAL:
        return FREE
    families = PRICES.get(provider, {})
    name = model.strip().lower()
    # The longest family first: claude-opus-5-5 is not claude-opus-5.
    for family in sorted(families, key=len, reverse=True):
        rest = name.removeprefix(family)
        # the family itself, or the family with a snapshot date at its end
        if name.startswith(family) and (
            not rest or (rest[0] in "-@" and rest[1:].isdigit() and len(rest) == 1 + DATE_SUFFIX)
        ):
            return families[family]
    return None


def cost(tokens: Tokens, price: Price) -> float:
    """What these tokens cost at this price, in US dollars."""
    read = price.cache_read if price.cache_read is not None else price.input * CACHE_READ_SHARE
    write = price.cache_write if price.cache_write is not None else price.input * CACHE_WRITE_SHARE
    return (
        tokens.input * price.input
        + tokens.output * price.output
        + (tokens.cache_read or 0) * read
        + (tokens.cache_write or 0) * write
    ) / MILLION


class ModelCall(BaseModel):
    """One run of a job, as it is kept. No prompt, no reply."""

    job: str
    provider: str
    model: str
    effort: str
    tokens: Tokens
    seconds: float
    # None: it worked. Else the class of what went wrong, such as "RateLimitError".
    error: str | None = None
    # For a turn of the runner: the in-game name it answered for, and the turn's number in the game master's store.
    name: str | None = None
    turn: int | None = None
    # For a job whose prompt can be edited: the version it ran with ("v3"), or "built-in", and why when it could not
    # read the live one.
    prompt: str | None = None


class Sum(BaseModel):
    """The calls of one day, job, model and effort together, as the database adds them up."""

    day: date
    job: str
    provider: str
    model: str
    # The effort the calls were made at; "default" is the provider's own, which is what a call without one ran at.
    effort: str = "default"
    # The in-game name a turn of the runner answered for; None for every other job.
    name: str | None = None
    calls: int
    failures: int
    requests: int
    input: int
    output: int
    cache_read: int
    cache_write: int
    seconds: float


class Line(BaseModel):
    """One line of the page: a day, a job or a model, with its tokens and what they are worth."""

    key: str
    label: str
    calls: int = 0
    failures: int = 0
    requests: int = 0
    input: int = 0
    output: int = 0
    cache_read: int = 0
    cache_write: int = 0
    seconds: float = 0
    # The estimate for the calls whose model has a price. None when none of them has.
    cost: float | None = None
    # known: every call is priced. part: some are. unknown: none is. free: a local model.
    priced: Literal["known", "part", "unknown", "free"] = "known"
    # Calls of this line whose model has no price.
    unpriced_calls: int = 0
    # Calls of this line that ran on the owner's machine.
    local_calls: int = 0


class Unknown(BaseModel):
    """A model that was used and has no price."""

    provider: str
    model: str
    calls: int
    why: str


class Failing(BaseModel):
    """A job whose last runs all failed."""

    job: str
    failures: int
    error: str
    since: str


class Listed(BaseModel):
    """One entry of the price list, for the page."""

    provider: str
    family: str
    input: float
    output: float
    cache_read: float
    cache_write: float
    note: str


class ModelLine(Line):
    """The calls of one model at one effort (#505): effort changes what a call costs, so each has a line of its own."""

    provider: str
    model: str
    # As it was stored: "default" for the provider's own effort. The page writes it beside the model.
    effort: str


class NameModelLine(Line):
    """The runner's turns of one in-game name on one model (#363): which model each agent answered on."""

    name: str
    provider: str
    model: str


class Usage(BaseModel):
    """What the Model use page shows for the last days."""

    days: int
    total: Line
    by_day: list[Line]
    by_job: list[Line]
    # A line for each model and effort that was used (#505).
    by_model: list[ModelLine]
    # The runner's turns by the in-game name they answered for: the page adds them up by the name's agent (#328).
    by_name: list[Line] = []
    # The same by name and model (#363): the page shows each agent's runs on each model it answered on.
    by_name_model: list[NameModelLine] = []
    unknown: list[Unknown]
    failing: list[Failing]
    prices_written: date
    prices_source: str
    prices: list[Listed]
    local: list[str]


def _add(line: Line, row: Sum, price: Price | None) -> None:
    line.calls += row.calls
    if row.provider in LOCAL:
        line.local_calls += row.calls
    line.failures += row.failures
    line.requests += row.requests
    line.input += row.input
    line.output += row.output
    line.cache_read += row.cache_read
    line.cache_write += row.cache_write
    line.seconds = round(line.seconds + row.seconds, 1)
    if price is None:
        line.unpriced_calls += row.calls
        return
    spent = cost(
        Tokens(input=row.input, output=row.output, cache_read=row.cache_read, cache_write=row.cache_write), price
    )
    line.cost = (line.cost or 0) + spent


def _settle[L: Line](line: L) -> L:
    if line.cost is not None:
        line.cost = round(line.cost, 4)
    if not line.calls:
        line.priced = "known"
    elif line.unpriced_calls == line.calls:
        line.priced = "unknown"
    elif line.unpriced_calls:
        line.priced = "part"
    else:
        # every call of it ran on the owner's machine: that is not a price of zero, it is no price at all
        line.priced = "free" if line.local_calls == line.calls else "known"
    return line


def listed() -> list[Listed]:
    """The price list as the page shows it, cache prices worked out."""
    out: list[Listed] = []
    for provider, families in PRICES.items():
        for family, price in families.items():
            out.append(
                Listed(
                    provider=provider,
                    family=family,
                    input=price.input,
                    output=price.output,
                    cache_read=price.cache_read if price.cache_read is not None else price.input * CACHE_READ_SHARE,
                    cache_write=(
                        price.cache_write if price.cache_write is not None else price.input * CACHE_WRITE_SHARE
                    ),
                    note=price.note,
                )
            )
    return out


def summarise(
    rows: Sequence[Sum], days: Sequence[date], failing: Sequence[Failing], job_labels: Mapping[str, str]
) -> Usage:
    """Totals by day, by job, and by model and effort. ``days``: every day of the span, oldest first, empty ones too."""
    total = Line(key="total", label="All")
    by_day = {day: Line(key=day.isoformat(), label=day.isoformat()) for day in days}
    by_job: dict[str, Line] = {}
    by_model: dict[tuple[str, str, str], ModelLine] = {}
    by_name: dict[str, Line] = {}
    by_name_model: dict[tuple[str, str, str], NameModelLine] = {}
    unknown: dict[tuple[str, str], Unknown] = {}
    for row in rows:
        price = price_of(row.provider, row.model)
        model = (row.provider, row.model)
        job = by_job.setdefault(row.job, Line(key=row.job, label=job_labels.get(row.job, row.job)))
        effort = row.effort or "default"
        named = by_model.setdefault(
            (*model, effort),
            ModelLine(
                key=f"{row.provider}/{row.model}@{effort}",
                label=f"{row.provider} {row.model}",
                provider=row.provider,
                model=row.model,
                effort=effort,
            ),
        )
        for line in (total, job, named, *([by_day[row.day]] if row.day in by_day else [])):
            _add(line, row, price)
        if row.job == "answer" and row.name:
            _add(by_name.setdefault(row.name, Line(key=row.name, label=row.name)), row, price)
            pair = by_name_model.setdefault(
                (row.name, *model),
                NameModelLine(
                    key=f"{row.name}|{row.provider}/{row.model}",
                    label=f"{row.provider} {row.model}",
                    name=row.name,
                    provider=row.provider,
                    model=row.model,
                ),
            )
            _add(pair, row, price)
        if price is None:
            entry = unknown.setdefault(
                model,
                Unknown(
                    provider=row.provider,
                    model=row.model,
                    calls=0,
                    why=UNKNOWN_WHY.get(row.provider, "This provider is not in this application's price list."),
                ),
            )
            entry.calls += row.calls
    return Usage(
        days=len(days),
        total=_settle(total),
        by_day=[_settle(line) for line in by_day.values()],
        by_job=sorted((_settle(line) for line in by_job.values()), key=lambda line: -line.calls),
        by_model=sorted((_settle(line) for line in by_model.values()), key=lambda line: -line.calls),
        by_name=sorted((_settle(line) for line in by_name.values()), key=lambda line: -line.calls),
        by_name_model=sorted((_settle(line) for line in by_name_model.values()), key=lambda line: -line.calls),
        unknown=sorted(unknown.values(), key=lambda entry: -entry.calls),
        failing=list(failing),
        prices_written=PRICES_WRITTEN,
        prices_source=PRICES_SOURCE,
        prices=listed(),
        local=sorted(LOCAL),
    )


def failing_jobs(
    latest: Mapping[str, Sequence[tuple[str, str | None]]], limit: int = FAILURES_IN_A_ROW
) -> list[Failing]:
    """The jobs whose newest runs failed, ``limit`` or more in a row.

    ``latest``: for each job, its runs newest first, as (when, error); the error is None for a run that worked.
    """
    out: list[Failing] = []
    for job, runs in latest.items():
        failed: list[tuple[str, str]] = []
        for at, error in runs:
            if error is None:
                break
            failed.append((at, error))
        if len(failed) >= limit:
            out.append(Failing(job=job, failures=len(failed), error=failed[0][1], since=failed[-1][0]))
    return out
