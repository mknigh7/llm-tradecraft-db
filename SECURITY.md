# Security policy

## Reporting a vulnerability

Please report a vulnerability privately, not in a public issue: on the
repository's **Security** tab, choose **Report a vulnerability**. That
opens a private advisory, which is not public: you and the maintainers
can read it.

Say what is affected, how to reproduce it and what it allows. You should
have an answer within a week.

## Supported versions

Fixes are made on `main`. There are no maintained release branches.

## Scope

The service is built for internal use by a small team, behind its proxy,
with access by API key. Section 10 of [docs/design.md](docs/design.md)
describes the security design and
[docs/known-limitations.md](docs/known-limitations.md) lists the known
gaps. A report of a way to exploit a gap listed there is still welcome.
