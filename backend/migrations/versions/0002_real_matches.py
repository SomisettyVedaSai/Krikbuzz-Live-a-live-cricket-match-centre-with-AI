"""Real matches, honest unknowns, moments, polls, demo food orders

Revision ID: 0002
Revises: 0001
"""
import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"


def upgrade() -> None:
    op.create_table('kv_store',
    sa.Column('key', sa.String(length=120), nullable=False),
    sa.Column('value', sa.Text(), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.PrimaryKeyConstraint('key')
    )
    op.create_table('food_orders',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('fulfilment', sa.String(length=16), nullable=False),
    sa.Column('location', sa.String(length=120), nullable=False),
    sa.Column('items_json', sa.Text(), nullable=False),
    sa.Column('total_paise', sa.Integer(), nullable=False),
    sa.Column('is_demo', sa.Boolean(), nullable=False),
    sa.Column('cancelled_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('food_orders', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_food_orders_user_id'), ['user_id'], unique=False)

    op.create_table('moments',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('match_id', sa.String(length=64), nullable=False),
    sa.Column('seq', sa.Integer(), nullable=False),
    sa.Column('ball_json', sa.Text(), nullable=False),
    sa.Column('note', sa.String(length=200), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['match_id'], ['matches.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('user_id', 'match_id', 'seq', name='uq_moment_user_ball')
    )
    with op.batch_alter_table('moments', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_moments_user_id'), ['user_id'], unique=False)

    op.create_table('poll_votes',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('match_id', sa.String(length=64), nullable=False),
    sa.Column('loop_number', sa.Integer(), nullable=False),
    sa.Column('poll_key', sa.String(length=40), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('option', sa.String(length=80), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['match_id'], ['matches.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('match_id', 'loop_number', 'poll_key', 'user_id', name='uq_poll_vote')
    )
    with op.batch_alter_table('balls', schema=None) as batch_op:
        batch_op.add_column(sa.Column('wides', sa.Integer(), server_default='0', nullable=False))
        batch_op.add_column(sa.Column('noballs', sa.Integer(), server_default='0', nullable=False))
        batch_op.add_column(sa.Column('byes', sa.Integer(), server_default='0', nullable=False))
        batch_op.add_column(sa.Column('legbyes', sa.Integer(), server_default='0', nullable=False))
        batch_op.add_column(sa.Column('penalty', sa.Integer(), server_default='0', nullable=False))
        batch_op.add_column(sa.Column('is_free_hit', sa.Boolean(), server_default='0', nullable=False))
        batch_op.add_column(sa.Column('retired_player', sa.String(length=80), nullable=True))
        batch_op.add_column(sa.Column('next_striker', sa.String(length=80), nullable=True))
        batch_op.add_column(sa.Column('next_non_striker', sa.String(length=80), nullable=True))
        batch_op.add_column(sa.Column('detail_level', sa.String(length=12), server_default='event', nullable=False))
        batch_op.add_column(sa.Column('source_ref', sa.String(length=64), nullable=True))
        batch_op.add_column(sa.Column('tracking_json', sa.Text(), nullable=True))
        batch_op.add_column(sa.Column('shot_region', sa.String(length=32), nullable=True))
        batch_op.alter_column('ball_speed_kph', existing_type=sa.Float(), nullable=True)
        batch_op.alter_column('shot_type', existing_type=sa.String(length=48), nullable=True)
        batch_op.alter_column('pitch_x', existing_type=sa.Float(), nullable=True)
        batch_op.alter_column('pitch_y', existing_type=sa.Float(), nullable=True)
        batch_op.drop_index(batch_op.f('ix_balls_match_seq'))

    with op.batch_alter_table('matches', schema=None) as batch_op:
        batch_op.add_column(sa.Column('mode', sa.String(length=16), server_default='simulated', nullable=False))
        batch_op.add_column(sa.Column('provider', sa.String(length=32), server_default='simulator', nullable=False))
        batch_op.add_column(sa.Column('provider_match_id', sa.String(length=80), nullable=True))
        batch_op.add_column(sa.Column('attribution', sa.String(length=240), server_default='', nullable=False))
        batch_op.add_column(sa.Column('interval_seconds', sa.Float(), server_default='2.6', nullable=False))
        batch_op.add_column(sa.Column('squads_json', sa.Text(), server_default='{}', nullable=False))
        batch_op.add_column(sa.Column('info_json', sa.Text(), server_default='{}', nullable=False))

    with op.batch_alter_table('users', schema=None) as batch_op:
        batch_op.add_column(sa.Column('is_bot', sa.Boolean(), server_default='0', nullable=False))
        batch_op.add_column(sa.Column('prefs_json', sa.Text(), server_default='{}', nullable=False))

    with op.batch_alter_table('push_subscriptions', schema=None) as batch_op:
        batch_op.add_column(sa.Column('kinds', sa.String(length=80), server_default='wicket', nullable=False))

    # carry existing extras into the per-type columns
    for column, kind in (("wides", "wide"), ("noballs", "noball"), ("byes", "bye"), ("legbyes", "legbye")):
        op.execute(f"UPDATE balls SET {column} = extras WHERE extra_type = '{kind}'")


def downgrade() -> None:
    for table in ("poll_votes", "moments", "food_orders", "kv_store"):
        op.drop_table(table)
    with op.batch_alter_table("push_subscriptions") as batch_op:
        batch_op.drop_column("kinds")
    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_column("prefs_json")
        batch_op.drop_column("is_bot")
    with op.batch_alter_table("matches") as batch_op:
        for name in ("info_json", "squads_json", "interval_seconds", "attribution", "provider_match_id", "provider", "mode"):
            batch_op.drop_column(name)
    with op.batch_alter_table("balls") as batch_op:
        for name in ("shot_region", "tracking_json", "source_ref", "detail_level", "next_non_striker", "next_striker",
                     "retired_player", "is_free_hit", "penalty", "legbyes", "byes", "noballs", "wides"):
            batch_op.drop_column(name)
