import type { BallEvent, MatchSnapshot, User } from '../types';

const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';
const SNAPSHOT_PREFIX = 'krikbuzz_snapshot_';
const BALLS_PREFIX = 'krikbuzz_balls_';
const LAST_SEQ_PREFIX = 'krikbuzz_last_seq_';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredAuth(token: string | null, user: User | null): void {
  try {
    if (token && user) {
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(USER_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function getStoredUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

export function saveOfflineSnapshot(matchId: string, snap: MatchSnapshot): void {
  try {
    localStorage.setItem(`${SNAPSHOT_PREFIX}${matchId}`, JSON.stringify(snap));
  } catch {
    // ignore
  }
}

export function loadOfflineSnapshot(matchId: string): MatchSnapshot | null {
  try {
    const raw = localStorage.getItem(`${SNAPSHOT_PREFIX}${matchId}`);
    return raw ? (JSON.parse(raw) as MatchSnapshot) : null;
  } catch {
    return null;
  }
}

export function saveOfflineBalls(matchId: string, balls: BallEvent[], lastSeq: number): void {
  try {
    const trimmed = balls.slice(-300);
    localStorage.setItem(`${BALLS_PREFIX}${matchId}`, JSON.stringify(trimmed));
    localStorage.setItem(`${LAST_SEQ_PREFIX}${matchId}`, String(lastSeq));
  } catch {
    // ignore
  }
}

export function loadOfflineBalls(matchId: string): { balls: BallEvent[]; lastSeq: number } {
  try {
    const raw = localStorage.getItem(`${BALLS_PREFIX}${matchId}`);
    const seq = Number(localStorage.getItem(`${LAST_SEQ_PREFIX}${matchId}`) || 0);
    return {
      balls: raw ? (JSON.parse(raw) as BallEvent[]) : [],
      lastSeq: Number.isFinite(seq) ? seq : 0,
    };
  } catch {
    return { balls: [], lastSeq: 0 };
  }
}
