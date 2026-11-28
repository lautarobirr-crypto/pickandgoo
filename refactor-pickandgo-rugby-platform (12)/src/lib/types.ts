export type StatValue = number | null;
export type Tiebreaker = "points" | "wins" | "draws" | "losses" | "played" | "name";

export interface Club {
  id: string;
  name: string;
  crest: string | null;
  city: string;
  venue: string;
  categories: string[];
  info: string;
  sourceUrl: string;
}

export interface Standing {
  id: string;
  clubId: string;
  category: string;
  played: StatValue;
  wins: StatValue;
  draws: StatValue;
  losses: StatValue;
  points: StatValue;
  manualRank: number | null;
}

export interface CompetitionCategory {
  id: string;
  name: string;
  order: number;
}

export interface CompetitionGroup {
  id: string;
  name: string;
  order: number;
  categoryId: string | null;
  standings: Standing[];
}

export interface QualificationRange {
  id: string;
  from: number;
  to: number;
  color: string;
  label: string;
}

export interface Competition {
  id: string;
  name: string;
  season: string;
  category: string;
  description: string;
  dataStatus: string;
  categories: CompetitionCategory[];
  groups: CompetitionGroup[];
  qualificationSpots: number;
  qualificationColor: string;
  ranges: QualificationRange[];
  tiebreakers: Tiebreaker[];
  sources: string[];
}

export interface Sponsor {
  id: string;
  name: string;
  logo: string | null;
  description: string;
  website: string;
  plan: string;
  active: boolean;
}

export interface CommercialPlan {
  id: string;
  name: string;
  listPrice: StatValue;
  promoPrice: StatValue;
  currency: string;
  durationMonths: number;
  publicationFrequencyDays: number | null;
  benefits: string[];
}

export interface Commercial {
  discountPercent: number;
  minimumMonths: number;
  contact: string;
  priceStatus: string;
  conditions: string[];
  plans: CommercialPlan[];
}

export interface BrandSettings {
  logo: string | null;
  logoNotice: string;
  instagramUrl: string;
  weeklyTitle: string;
  weeklyText: string;
}

export interface Fixture {
  id: string;
  date: string;
  time: string;
  competition: string;
  round: string;
  description: string;
  venue: string;
}

export interface Lead {
  id: string;
  at: string;
  name: string;
  brand: string;
  email: string;
  phone: string;
  message: string;
}

export interface AuditEntry {
  id: string;
  at: string;
  action: string;
  detail: string;
}

export interface CloudSnapshotMeta {
  id: string;
  revision: number;
  label: string;
  summary: string;
  bytes: number;
  createdAt: string;
}

export interface CloudStatus {
  connected: boolean;
  mode: "external-cloud" | "env-cloud" | "server-postgres";
  storageLabel: string;
  hostMasked: string;
  sslEnabled: boolean;
  latencyMs: number;
  revision: number;
  counts: {
    clubs: number;
    competitions: number;
    sponsors: number;
    agenda: number;
    leads: number;
    snapshots: number;
  };
  remoteConfigured: boolean;
  lastUpdatedAt: string;
}

export interface AppState {
  version: number;
  revision: number;
  updatedAt: string;
  clubs: Club[];
  competitions: Competition[];
  sponsors: Sponsor[];
  commercial: Commercial;
  settings: BrandSettings;
  agenda: Fixture[];
}

export interface StateResponse extends AppState {
  storageLabel: string;
}

export type StoryKind = "table" | "club" | "sponsors" | "agenda";

export interface StoryRequest {
  kind: StoryKind;
  competitionId?: string;
  groupId?: string;
  clubId?: string;
}

export type DeviceMode = "desktop" | "mobile";

export const DEFAULT_BRAND_LOGO = "/images/pickandgo-logo.png";
export const STORY_WIDTH = 1080;
export const STORY_HEIGHT = 1920;
export const STORY_FILENAME = "PickandGo-Story.png";
