"""Schema of Krikbuzz Live 1.0, exactly as create_all() built it

Revision ID: 0001
Revises: -
"""
import sqlalchemy as sa
from alembic import op

revision = "0001"
down_revision = None


def upgrade() -> None:
    op.create_table('matches',
    sa.Column('id', sa.String(length=64), nullable=False),
    sa.Column('title', sa.String(length=200), nullable=False),
    sa.Column('series', sa.String(length=160), nullable=False),
    sa.Column('venue', sa.String(length=160), nullable=False),
    sa.Column('format', sa.String(length=32), nullable=False),
    sa.Column('team_a', sa.String(length=80), nullable=False),
    sa.Column('team_a_short', sa.String(length=10), nullable=False),
    sa.Column('team_a_color', sa.String(length=16), nullable=False),
    sa.Column('team_b', sa.String(length=80), nullable=False),
    sa.Column('team_b_short', sa.String(length=10), nullable=False),
    sa.Column('team_b_color', sa.String(length=16), nullable=False),
    sa.Column('overs_per_innings', sa.Integer(), nullable=False),
    sa.Column('status', sa.String(length=32), nullable=False),
    sa.Column('current_innings', sa.Integer(), nullable=False),
    sa.Column('loop_number', sa.Integer(), nullable=False),
    sa.Column('last_seq', sa.Integer(), nullable=False),
    sa.Column('toss_text', sa.String(length=200), nullable=False),
    sa.Column('batting_first', sa.String(length=80), nullable=False),
    sa.Column('target_runs', sa.Integer(), nullable=True),
    sa.Column('result_text', sa.String(length=240), nullable=True),
    sa.Column('is_looping', sa.Boolean(), nullable=False),
    sa.Column('is_paused', sa.Boolean(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_table('users',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('email', sa.String(length=255), nullable=False),
    sa.Column('name', sa.String(length=120), nullable=False),
    sa.Column('password_hash', sa.String(length=255), nullable=False),
    sa.Column('role', sa.String(length=20), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('users', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_users_email'), ['email'], unique=True)

    op.create_table('balls',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('match_id', sa.String(length=64), nullable=False),
    sa.Column('seq', sa.Integer(), nullable=False),
    sa.Column('loop_number', sa.Integer(), nullable=False),
    sa.Column('innings', sa.Integer(), nullable=False),
    sa.Column('over_number', sa.Integer(), nullable=False),
    sa.Column('ball_in_over', sa.Integer(), nullable=False),
    sa.Column('display_over', sa.String(length=12), nullable=False),
    sa.Column('is_legal', sa.Boolean(), nullable=False),
    sa.Column('batting_team', sa.String(length=80), nullable=False),
    sa.Column('bowling_team', sa.String(length=80), nullable=False),
    sa.Column('batsman', sa.String(length=80), nullable=False),
    sa.Column('non_striker', sa.String(length=80), nullable=False),
    sa.Column('bowler', sa.String(length=80), nullable=False),
    sa.Column('runs_bat', sa.Integer(), nullable=False),
    sa.Column('extras', sa.Integer(), nullable=False),
    sa.Column('extra_type', sa.String(length=16), nullable=True),
    sa.Column('total_runs', sa.Integer(), nullable=False),
    sa.Column('is_wicket', sa.Boolean(), nullable=False),
    sa.Column('wicket_type', sa.String(length=32), nullable=True),
    sa.Column('dismissed_player', sa.String(length=80), nullable=True),
    sa.Column('fielder', sa.String(length=80), nullable=True),
    sa.Column('ball_speed_kph', sa.Float(), nullable=False),
    sa.Column('shot_type', sa.String(length=48), nullable=False),
    sa.Column('shot_angle', sa.Integer(), nullable=True),
    sa.Column('shot_distance', sa.Float(), nullable=True),
    sa.Column('pitch_x', sa.Float(), nullable=False),
    sa.Column('pitch_y', sa.Float(), nullable=False),
    sa.Column('commentary', sa.Text(), nullable=False),
    sa.Column('commentary_provider', sa.String(length=40), nullable=False),
    sa.Column('commentary_ready', sa.Boolean(), nullable=False),
    sa.Column('turning_point', sa.Boolean(), nullable=False),
    sa.Column('score_runs', sa.Integer(), nullable=False),
    sa.Column('score_wickets', sa.Integer(), nullable=False),
    sa.Column('legal_balls_total', sa.Integer(), nullable=False),
    sa.Column('win_prob_a', sa.Float(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['match_id'], ['matches.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('match_id', 'seq', name='uq_ball_match_seq')
    )
    with op.batch_alter_table('balls', schema=None) as batch_op:
        batch_op.create_index('ix_balls_match_loop_innings', ['match_id', 'loop_number', 'innings'], unique=False)
        batch_op.create_index('ix_balls_match_seq', ['match_id', 'seq'], unique=False)

    op.create_table('chat_messages',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('match_id', sa.String(length=64), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('user_name', sa.String(length=120), nullable=False),
    sa.Column('user_role', sa.String(length=20), nullable=False),
    sa.Column('text', sa.String(length=500), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['match_id'], ['matches.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('chat_messages', schema=None) as batch_op:
        batch_op.create_index('ix_chat_match_created', ['match_id', 'created_at'], unique=False)

    op.create_table('innings_summaries',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('match_id', sa.String(length=64), nullable=False),
    sa.Column('loop_number', sa.Integer(), nullable=False),
    sa.Column('innings', sa.Integer(), nullable=False),
    sa.Column('batting_team', sa.String(length=80), nullable=False),
    sa.Column('score_line', sa.String(length=80), nullable=False),
    sa.Column('headline', sa.String(length=220), nullable=False),
    sa.Column('highlights_json', sa.Text(), nullable=False),
    sa.Column('top_performer', sa.String(length=160), nullable=False),
    sa.Column('provider', sa.String(length=40), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['match_id'], ['matches.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('match_id', 'loop_number', 'innings', name='uq_summary_match_loop_innings')
    )
    op.create_table('leaderboard_scores',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('match_id', sa.String(length=64), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('points', sa.Integer(), nullable=False),
    sa.Column('exact_hits', sa.Integer(), nullable=False),
    sa.Column('close_hits', sa.Integer(), nullable=False),
    sa.Column('total_predictions', sa.Integer(), nullable=False),
    sa.Column('current_streak', sa.Integer(), nullable=False),
    sa.Column('best_streak', sa.Integer(), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['match_id'], ['matches.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('match_id', 'user_id', name='uq_lb_match_user')
    )
    with op.batch_alter_table('leaderboard_scores', schema=None) as batch_op:
        batch_op.create_index('ix_lb_match_points', ['match_id', 'points'], unique=False)

    op.create_table('predictions',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('match_id', sa.String(length=64), nullable=False),
    sa.Column('loop_number', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('innings', sa.Integer(), nullable=False),
    sa.Column('over', sa.Integer(), nullable=False),
    sa.Column('bucket', sa.String(length=12), nullable=False),
    sa.Column('actual_runs', sa.Integer(), nullable=True),
    sa.Column('actual_bucket', sa.String(length=12), nullable=True),
    sa.Column('points_awarded', sa.Integer(), nullable=True),
    sa.Column('scored', sa.Boolean(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['match_id'], ['matches.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('match_id', 'loop_number', 'user_id', 'innings', 'over', name='uq_prediction_one_per_over')
    )
    with op.batch_alter_table('predictions', schema=None) as batch_op:
        batch_op.create_index('ix_predictions_match_lookup', ['match_id', 'loop_number', 'innings', 'over'], unique=False)

    op.create_table('push_subscriptions',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('match_id', sa.String(length=64), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=True),
    sa.Column('endpoint', sa.Text(), nullable=False),
    sa.Column('p256dh', sa.Text(), nullable=False),
    sa.Column('auth', sa.Text(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('endpoint')
    )


def downgrade() -> None:
    raise NotImplementedError("0001 is the baseline")
