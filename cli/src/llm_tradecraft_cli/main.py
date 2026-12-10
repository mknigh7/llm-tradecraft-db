"""The `ltdb` command."""

import argparse
import getpass
import os
import sys
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any

from llm_tradecraft_cli import api, render, skill
from llm_tradecraft_cli.commands import COMMANDS, GROUPS, Arg, Command, Request

DESCRIPTION = (
    "Read and curate the threat reports in llm-tradecraft-db. Search first, then fetch a "
    "report by its ID. Run `ltdb login` once to store the server address and your API key."
)
OUTPUT = argparse.ArgumentParser(add_help=False)
OUTPUT.add_argument(
    "--json", action="store_true", help="print compact JSON instead of text, for scripts"
)
OUTPUT.add_argument(
    "--full", action="store_true", help="print the API's whole answer as JSON, nothing left out"
)

ClientFactory = Callable[[], api.Client]


def make_client(config: api.Config) -> api.Client:
    return api.Client(config)


def _add_argument(parser: argparse.ArgumentParser, arg: Arg) -> None:
    options: dict[str, Any] = {"help": arg.help}
    if arg.flag == "on":
        options["action"] = "store_true"
    elif arg.flag == "bool":
        options["action"] = argparse.BooleanOptionalAction
        options["default"] = None
    else:
        options["type"] = arg.kind
        if arg.choices:
            options["choices"] = arg.choices
        if arg.many:
            options["action"] = "append"
        if arg.positional and arg.optional:
            options["nargs"] = "?"
    if arg.positional:
        parser.add_argument(arg.dest, **options)
    else:
        parser.add_argument(arg.name, dest=arg.dest, required=arg.required, **options)


def describe(command: Command) -> str:
    parts = [command.summary, command.details, f"Needs a key with the {command.role} role."]
    return "\n\n".join(part for part in parts if part)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="ltdb", description=DESCRIPTION)
    root = parser.add_subparsers(dest="command", metavar="COMMAND", required=True)
    groups: dict[tuple[str, ...], Any] = {(): root}

    def group(path: tuple[str, ...]) -> Any:
        if path not in groups:
            holder = group(path[:-1]).add_parser(
                path[-1], help=GROUPS[path], description=GROUPS[path]
            )
            groups[path] = holder.add_subparsers(
                dest="_".join(path), metavar="COMMAND", required=True
            )
        return groups[path]

    for command in COMMANDS:
        leaf = group(command.path[:-1]).add_parser(
            command.path[-1],
            help=command.summary,
            description=describe(command),
            parents=[OUTPUT],
            formatter_class=argparse.RawDescriptionHelpFormatter,
        )
        for arg in command.args:
            _add_argument(leaf, arg)
        leaf.set_defaults(definition=command)

    login = root.add_parser(
        "login",
        help="store the server address and your API key",
        description=(
            "Store the server address and your API key in a file only you can read. "
            "The key is asked for, never given as an argument, so it stays out of the "
            "shell history. LTDB_URL and LTDB_KEY in the environment override the file."
        ),
    )
    login.add_argument("--url", help="the server's address, such as https://tradecraft.example")
    login.set_defaults(special=_login)
    install = root.add_parser(
        "skill",
        help="print or install the Claude Code skill",
        description=(
            "Print the Claude Code skill that teaches the use of this command, or "
            "install it. The skill is made from the same definitions as this help."
        ),
    )
    install.add_argument(
        "--install",
        action="store_true",
        help="write its files to ~/.claude/skills/llm-tradecraft/",
    )
    install.add_argument(
        "--reference",
        action="store_true",
        help="print its reference.md, the main commands' options, instead of SKILL.md",
    )
    install.add_argument("--dir", help="with --install: the skills directory to write under")
    install.set_defaults(special=_skill)
    return parser


def build_request(command: Command, args: argparse.Namespace, spec: dict[str, Any]) -> Request:
    """Put each argument where the API takes it."""
    request = Request(operation=command.operation)
    for arg in command.args:
        value = getattr(args, arg.dest)
        if not arg.api_name or value is None or value is False and arg.flag == "on":
            continue
        name = arg.api_name
        if name in spec["path"]:
            request.path[name] = value
        elif name in spec["query"]:
            request.query[name] = value
        elif name in spec["header"]:
            request.headers[name] = value
        elif name in spec.get("fields", ()):
            if request.body is None:
                request.body = {}
            request.body[name] = value
        else:
            raise ValueError(f"{command.name}: the API has no `{name}` for {command.operation}")
    return request


def _run(command: Command, args: argparse.Namespace, client: api.Client) -> str:
    request = build_request(command, args, api.operations()[command.operation])
    if command.prepare is not None:
        command.prepare(args, request)

    def call(request: Request) -> Any:
        return client.call(
            request.operation,
            path=request.path,
            query=request.query,
            headers=request.headers,
            body=request.body,
        )

    answer = call(request) if command.fetch is None else command.fetch(call, args, request)
    if isinstance(answer, bytes):
        try:
            Path(args.out).write_bytes(answer)
        except OSError as error:
            raise api.CliError(f"{args.out} could not be written: {error.strerror}") from None
        kind = _picture_type(answer)
        if args.json or args.full:
            written = {"file": args.out, "bytes": len(answer)}
            return render.compact_json(written | ({"type": kind} if kind else {}))
        return f"Wrote {len(answer)} bytes to {args.out}{f' ({kind})' if kind else ''}."
    if answer is None:
        return render.compact_json({"ok": True}) if args.json or args.full else command.done
    if args.full:
        return render.compact_json(answer)
    shaped = command.shape(answer)
    if command.after is not None:
        shaped = command.after(args, shaped)
    return render.compact_json(shaped) if args.json else command.show(shaped)


def _login(args: argparse.Namespace, client_factory: ClientFactory | None) -> str:
    path = api.config_path()
    stored = api.read_file(path)
    url = args.url or stored.get("url") or os.environ.get("LTDB_URL")
    if not url:
        raise api.CliError("Give the server's address with --url.")
    url = api._check_url(url)
    key = getpass.getpass("API key: ") if sys.stdin.isatty() else sys.stdin.readline()
    key = key.strip()
    if not key:
        raise api.CliError("No key was given.")
    who = make_client(api.Config(url=url, key=key)).call("get_current_key")
    api.write_file(path, url, key)
    return f"Stored in {path}. The key is `{who['name']}`, with the {who['role']} role."


def _skill(args: argparse.Namespace, client_factory: ClientFactory | None) -> str:
    if not args.install:
        return (skill.reference() if args.reference else skill.text()).rstrip("\n")
    if args.reference:
        raise api.CliError("--install writes every file of the skill: leave out --reference.")
    base = Path(args.dir) if args.dir else Path.home() / ".claude" / "skills"
    folder = base / skill.NAME
    written = []
    for name, text in skill.files().items():
        target = folder / name
        try:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(text, encoding="utf-8")
        except OSError as error:
            raise api.CliError(f"{target} could not be written: {error.strerror}") from None
        written.append(str(target))
    return "Wrote " + " and ".join(written) + "."


def main(argv: Sequence[str] | None = None, client_factory: ClientFactory | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        if hasattr(args, "special"):
            print(args.special(args, client_factory))
        else:
            client = client_factory() if client_factory else make_client(api.load_config())
            print(_run(args.definition, args, client))
    except api.CliError as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    except OSError as error:
        if isinstance(error, BrokenPipeError):
            return 0
        print(f"error: {error.strerror or type(error).__name__}", file=sys.stderr)
        return 1
    return 0


def run() -> None:
    sys.exit(main())


def _picture_type(data: bytes) -> str | None:
    """What a saved picture is, by its first bytes: the name given to the
    file does not say, and a figure is a WebP or, when older, a PNG."""
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    return None


if __name__ == "__main__":
    run()
