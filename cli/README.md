# ltdb

The command-line client of llm-tradecraft-db. Standard library only.

```bash
uv tool install ./cli        # from a checkout; installs the `ltdb` command
ltdb login --url https://tradecraft.example
ltdb search "persistence through scheduled tasks" --technique T1053
ltdb evidence 12 --json
ltdb skill --install         # the Claude Code skill
```

`ltdb --help` lists the commands. The server address and key are kept in
`~/.config/llm-tradecraft/config.toml`, readable by you only; `LTDB_URL`
and `LTDB_KEY` override it.
