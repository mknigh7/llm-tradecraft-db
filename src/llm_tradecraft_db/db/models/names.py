"""What decides names besides the entities themselves: the policy a model
is asked by, and the names that are never an entity (design 6.4)."""

from datetime import datetime

from sqlalchemy import BigInteger, CheckConstraint, Identity, Index, Text, func, text
from sqlalchemy.orm import Mapped, mapped_column

from llm_tradecraft_db.db.base import Base, enum_check
from llm_tradecraft_db.db.enums import EntityKind


class NamesPolicy(Base):
    """One version of the text that says what an actor, a tool and a malware
    family are for this library, and what is not an entity.

    Rows are only added. The newest is the active one; a model's answer
    about a name records the one it was made against.
    """

    __tablename__ = "names_policy"
    __table_args__ = (CheckConstraint("sha256 ~ '^[0-9a-f]{64}$'", name="sha256_hex"),)

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    text: Mapped[str] = mapped_column(Text)
    sha256: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    created_by: Mapped[str] = mapped_column(Text)


class RejectedName(Base):
    """A name an operator said is never an entity of a kind.

    A mention that writes it is rejected without anyone being asked, unless
    an entity of the kind has the name as an alias.
    """

    __tablename__ = "rejected_name"
    __table_args__ = (
        Index("uq_rejected_name_kind_name", "kind", text("lower(name)"), unique=True),
        CheckConstraint(enum_check("kind", EntityKind), name="kind"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    kind: Mapped[str] = mapped_column(Text)
    name: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    created_by: Mapped[str] = mapped_column(Text)
