"""A static OAuth client registration records the authorization server it is for.

Nullable on purpose: existing registrations get their issuer from discovery the
first time they are used.

Revision ID: a41c7e9b2f60
Revises: c4d8e2f1a7b3
"""

import sqlalchemy as sa

from alembic import op


revision = "a41c7e9b2f60"
down_revision = "c4d8e2f1a7b3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "mcp_server_oauth_credentials",
        sa.Column("issuer", sa.String(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("mcp_server_oauth_credentials", "issuer")
