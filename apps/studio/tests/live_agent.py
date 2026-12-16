"""A manual check of the real agent against a running game master service and model.

Not collected by pytest. Run: uv run python tests/live_agent.py "your request"
"""

import asyncio
import sys

from studio.agent import StrandsRunner, TextDelta, ToolFinished, ToolStarted
from studio.config import load_settings


async def main(prompt: str) -> None:
    runner = StrandsRunner(load_settings())
    runner.connect()
    choice = runner.default_choice()
    print("info:", runner.info(choice).model_dump_json())
    try:
        async for event in runner.run([], prompt, choice):
            match event:
                case TextDelta():
                    print(event.text, end="", flush=True)
                case ToolStarted():
                    print(f"\n[tool {event.name} {dict(event.args)}]", flush=True)
                case ToolFinished():
                    print(f"[{'error' if event.is_error else 'ok'}: {event.result[:160]!r}]", flush=True)
    finally:
        runner.close()
    print()


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1] if len(sys.argv) > 1 else "What is in the canon?"))
