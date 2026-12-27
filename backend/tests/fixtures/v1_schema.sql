-- The tables exactly as version 1.0 of the app created them (SQLite).
CREATE TABLE users (
	id INTEGER NOT NULL, 
	email VARCHAR(255) NOT NULL, 
	name VARCHAR(120) NOT NULL, 
	password_hash VARCHAR(255) NOT NULL, 
	role VARCHAR(20) NOT NULL, 
	created_at DATETIME NOT NULL, 
	PRIMARY KEY (id)
);
CREATE UNIQUE INDEX ix_users_email ON users (email);
CREATE TABLE matches (
	id VARCHAR(64) NOT NULL, 
	title VARCHAR(200) NOT NULL, 
	series VARCHAR(160) NOT NULL, 
	venue VARCHAR(160) NOT NULL, 
	format VARCHAR(32) NOT NULL, 
	team_a VARCHAR(80) NOT NULL, 
	team_a_short VARCHAR(10) NOT NULL, 
	team_a_color VARCHAR(16) NOT NULL, 
	team_b VARCHAR(80) NOT NULL, 
	team_b_short VARCHAR(10) NOT NULL, 
	team_b_color VARCHAR(16) NOT NULL, 
	overs_per_innings INTEGER NOT NULL, 
	status VARCHAR(32) NOT NULL, 
	current_innings INTEGER NOT NULL, 
	loop_number INTEGER NOT NULL, 
	last_seq INTEGER NOT NULL, 
	toss_text VARCHAR(200) NOT NULL, 
	batting_first VARCHAR(80) NOT NULL, 
	target_runs INTEGER, 
	result_text VARCHAR(240), 
	is_looping BOOLEAN NOT NULL, 
	is_paused BOOLEAN NOT NULL, 
	created_at DATETIME NOT NULL, 
	updated_at DATETIME NOT NULL, 
	PRIMARY KEY (id)
);
CREATE TABLE balls (
	id INTEGER NOT NULL, 
	match_id VARCHAR(64) NOT NULL, 
	seq INTEGER NOT NULL, 
	loop_number INTEGER NOT NULL, 
	innings INTEGER NOT NULL, 
	over_number INTEGER NOT NULL, 
	ball_in_over INTEGER NOT NULL, 
	display_over VARCHAR(12) NOT NULL, 
	is_legal BOOLEAN NOT NULL, 
	batting_team VARCHAR(80) NOT NULL, 
	bowling_team VARCHAR(80) NOT NULL, 
	batsman VARCHAR(80) NOT NULL, 
	non_striker VARCHAR(80) NOT NULL, 
	bowler VARCHAR(80) NOT NULL, 
	runs_bat INTEGER NOT NULL, 
	extras INTEGER NOT NULL, 
	extra_type VARCHAR(16), 
	total_runs INTEGER NOT NULL, 
	is_wicket BOOLEAN NOT NULL, 
	wicket_type VARCHAR(32), 
	dismissed_player VARCHAR(80), 
	fielder VARCHAR(80), 
	ball_speed_kph FLOAT NOT NULL, 
	shot_type VARCHAR(48) NOT NULL, 
	shot_angle INTEGER, 
	shot_distance FLOAT, 
	pitch_x FLOAT NOT NULL, 
	pitch_y FLOAT NOT NULL, 
	commentary TEXT NOT NULL, 
	commentary_provider VARCHAR(40) NOT NULL, 
	commentary_ready BOOLEAN NOT NULL, 
	turning_point BOOLEAN NOT NULL, 
	score_runs INTEGER NOT NULL, 
	score_wickets INTEGER NOT NULL, 
	legal_balls_total INTEGER NOT NULL, 
	win_prob_a FLOAT NOT NULL, 
	created_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_ball_match_seq UNIQUE (match_id, seq), 
	FOREIGN KEY(match_id) REFERENCES matches (id) ON DELETE CASCADE
);
CREATE INDEX ix_balls_match_seq ON balls (match_id, seq);
CREATE INDEX ix_balls_match_loop_innings ON balls (match_id, loop_number, innings);
CREATE TABLE predictions (
	id INTEGER NOT NULL, 
	match_id VARCHAR(64) NOT NULL, 
	loop_number INTEGER NOT NULL, 
	user_id INTEGER NOT NULL, 
	innings INTEGER NOT NULL, 
	over INTEGER NOT NULL, 
	bucket VARCHAR(12) NOT NULL, 
	actual_runs INTEGER, 
	actual_bucket VARCHAR(12), 
	points_awarded INTEGER, 
	scored BOOLEAN NOT NULL, 
	created_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_prediction_one_per_over UNIQUE (match_id, loop_number, user_id, innings, over), 
	FOREIGN KEY(match_id) REFERENCES matches (id) ON DELETE CASCADE, 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);
CREATE INDEX ix_predictions_match_lookup ON predictions (match_id, loop_number, innings, over);
CREATE TABLE leaderboard_scores (
	id INTEGER NOT NULL, 
	match_id VARCHAR(64) NOT NULL, 
	user_id INTEGER NOT NULL, 
	points INTEGER NOT NULL, 
	exact_hits INTEGER NOT NULL, 
	close_hits INTEGER NOT NULL, 
	total_predictions INTEGER NOT NULL, 
	current_streak INTEGER NOT NULL, 
	best_streak INTEGER NOT NULL, 
	updated_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_lb_match_user UNIQUE (match_id, user_id), 
	FOREIGN KEY(match_id) REFERENCES matches (id) ON DELETE CASCADE, 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);
CREATE INDEX ix_lb_match_points ON leaderboard_scores (match_id, points);
CREATE TABLE chat_messages (
	id INTEGER NOT NULL, 
	match_id VARCHAR(64) NOT NULL, 
	user_id INTEGER NOT NULL, 
	user_name VARCHAR(120) NOT NULL, 
	user_role VARCHAR(20) NOT NULL, 
	text VARCHAR(500) NOT NULL, 
	created_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(match_id) REFERENCES matches (id) ON DELETE CASCADE, 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);
CREATE INDEX ix_chat_match_created ON chat_messages (match_id, created_at);
CREATE TABLE innings_summaries (
	id INTEGER NOT NULL, 
	match_id VARCHAR(64) NOT NULL, 
	loop_number INTEGER NOT NULL, 
	innings INTEGER NOT NULL, 
	batting_team VARCHAR(80) NOT NULL, 
	score_line VARCHAR(80) NOT NULL, 
	headline VARCHAR(220) NOT NULL, 
	highlights_json TEXT NOT NULL, 
	top_performer VARCHAR(160) NOT NULL, 
	provider VARCHAR(40) NOT NULL, 
	created_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_summary_match_loop_innings UNIQUE (match_id, loop_number, innings), 
	FOREIGN KEY(match_id) REFERENCES matches (id) ON DELETE CASCADE
);
CREATE TABLE push_subscriptions (
	id INTEGER NOT NULL, 
	match_id VARCHAR(64) NOT NULL, 
	user_id INTEGER, 
	endpoint TEXT NOT NULL, 
	p256dh TEXT NOT NULL, 
	auth TEXT NOT NULL, 
	created_at DATETIME NOT NULL, 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE SET NULL, 
	UNIQUE (endpoint)
);
