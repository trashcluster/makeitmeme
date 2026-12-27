export type GameMode = 'normal' | 'same_meme' | 'topics' | 'relaxed';

export type SessionStatus =
  | 'lobby'
  | 'creating'
  | 'voting'
  | 'round_results'
  | 'finished';

export type TextAlign = 'left' | 'center' | 'right';

export interface CaptionBox {
  id: string;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  width: number; // normalized 0..1
  height: number; // normalized 0..1
  align: TextAlign;
  color: string;
  strokeColor: string;
  uppercase: boolean;
  placeholder: string;
}

export interface MemeTemplate {
  id: string;
  slug: string;
  name: string;
  filename: string;
  width: number;
  height: number;
  boxes: CaptionBox[];
  tags: string[];
  enabled: boolean;
  isDefault: boolean;
  createdAt: number;
}

export interface Topic {
  id: string;
  text: string;
  enabled: boolean;
  createdAt: number;
}

export interface SessionConfig {
  mode: GameMode;
  rounds: number; // 1..8
  createSeconds: number; // 30..180
  voteSeconds: number; // 15..60
  sfwFilter: boolean;
}

export type VoteChoice = 'upvote' | 'meh' | 'downvote';
export type ReactionEmoji = '😂' | '🔥' | '💀' | '👏' | '❤️';

export type AlbumDeliveryStatus = 'pending' | 'sent' | 'failed' | 'blocked' | 'skipped';

export interface PlayerInfo {
  telegramId: string;
  username: string | null;
  firstName: string;
  avatarUrl: string | null;
  connected: boolean;
  isHost: boolean;
  score: number;
  memeBuddyReceived: number;
  reactionsReceived: number;
  albumStatus: AlbumDeliveryStatus;
  albumError: string | null;
  joinedAt: number;
}

export interface SessionMemeRecord {
  id: string;
  sessionId: string;
  roundNumber: number;
  authorTelegramId: string;
  authorName: string;
  templateId: string;
  templateName: string;
  templateFilename: string;
  templateBoxes: CaptionBox[];
  topicText: string | null;
  captions: string[];
  renderedPath: string | null;
  renderedUrl: string | null;
  score: number;
  upvoteCount: number;
  mehCount: number;
  downvoteCount: number;
  buddyCount: number;
  reactions: Record<string, number>;
  createdAt: number;
}

export interface ActiveMemeDraft {
  template: {
    id: string;
    name: string;
    filename: string;
    imageUrl: string;
    width: number;
    height: number;
    boxes: CaptionBox[];
  };
  captions: string[];
  submitted: boolean;
  swapsRemaining: number;
}

export interface VotingShowcaseMeme {
  id: string;
  roundNumber: number;
  templateName: string;
  templateImageUrl: string;
  templateWidth: number;
  templateHeight: number;
  boxes: CaptionBox[];
  captions: string[];
  topicText: string | null;
  renderedUrl: string | null;
  isOwn: boolean;
  authorName: string | null; // revealed after voting / in round_results / in relaxed mode
  authorTelegramId: string | null;
  myVote: VoteChoice | null;
  myBuddy: boolean;
  reactions: Record<string, number>;
}

export interface RoundResultEntry {
  memeId: string;
  authorTelegramId: string;
  authorName: string;
  templateName: string;
  templateImageUrl: string;
  boxes: CaptionBox[];
  captions: string[];
  renderedUrl: string | null;
  score: number;
  upvoteCount: number;
  mehCount: number;
  downvoteCount: number;
  buddyCount: number;
  reactions: Record<string, number>;
}

export interface ScoreboardEntry {
  rank: number;
  telegramId: string;
  firstName: string;
  username: string | null;
  score: number;
  memeBuddyReceived: number;
  reactionsReceived: number;
  albumStatus: AlbumDeliveryStatus;
}

export interface SessionStateSnapshot {
  sessionId: string;
  code: string;
  status: SessionStatus;
  hostTelegramId: string;
  config: SessionConfig;
  currentRound: number;
  totalRounds: number;
  topicText: string | null;
  phaseEndsAt: number | null;
  serverNow: number;
  emptySince: number | null;
  players: PlayerInfo[];
  submittedCount: number;
  totalPlayers: number;
  myDraft: ActiveMemeDraft | null;
  votingMeme: VotingShowcaseMeme | null;
  votingIndex: number;
  votingTotal: number;
  buddyUsedThisRound: boolean;
  roundResults: RoundResultEntry[];
  finalScoreboard: ScoreboardEntry[];
  finalMemes: RoundResultEntry[];
  myAlbumStatus: AlbumDeliveryStatus | null;
  soloMode: boolean;
  botUsername: string | null;
}

export interface AdminSessionSummary {
  id: string;
  code: string;
  hostTelegramId: string;
  hostName: string;
  mode: GameMode;
  status: SessionStatus;
  config: SessionConfig;
  emptySince: number | null;
  expiresAt: number | null;
  playerCount: number;
  connectedCount: number;
  memeCount: number;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
}

export interface BotStatus {
  configured: boolean;
  connected: boolean;
  botUsername: string | null;
  botName: string | null;
  lastError: string | null;
}
