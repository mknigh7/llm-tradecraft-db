"""Support for the browser tests of the frontend: a seeded test database
and a stand-in for the embedding model.

Nothing here is used by the API or the worker. The seed writes only to a
database whose name ends in `_e2e`.
"""
