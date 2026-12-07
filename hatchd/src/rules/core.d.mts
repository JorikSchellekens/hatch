// Types for core.mjs (the host imports it; hatchd uses it as JavaScript).
export type Trigger = { type: string; [k: string]: unknown };
export type State = { type: string; [k: string]: unknown };
export type Step = { type: string; [k: string]: unknown };
export type Rule = {
  id: string;
  name: string;
  when: Trigger;
  if?: State[];
  do: Step[];
  on?: boolean;
  onAt?: number;
  cooldown?: number;
};
export type RuleContext = {
  app?: string;
  received?: boolean;
  action?: (appId: string, actionId: string) => { params?: Record<string, { type: string; default?: unknown }> } | null;
  isLocalApp?: (appId: string) => boolean;
};

export const TRIGGERS: string[];
export const STATES: string[];
export const STEPS: string[];
export const MAX_STEPS: number;
export const MAX_STATES: number;
export const MAX_RULES_PER_APP: number;
export const DEFAULT_COOLDOWN: number;
export const RULE_ID_RE: RegExp;
export const APP_ID_RE: RegExp;
export const EVENT_RE: RegExp;
export const PLACE_RE: RegExp;
export const COLLECTION_RE: RegExp;

export function hhmm(v: unknown): string | null;
export function validateRule(input: unknown, ctx?: RuleContext, prev?: Rule | null): { rule: Rule; errors?: undefined } | { errors: string[]; rule?: undefined };
export function validateRules(list: unknown, ctx?: RuleContext): { rules: Rule[]; errors: string[] };
export function fillParams(spec: Record<string, { type: string; default?: unknown }>, given: Record<string, unknown>): Record<string, unknown>;
export function capsOf(rule: Pick<Rule, 'when' | 'do'> & { if?: State[] }, opts?: { received?: boolean }): string[];
export function capsOfTrigger(trigger: Trigger, opts?: { received?: boolean }): string[];
export function effectiveOn(rule: Pick<Rule, 'on' | 'onAt'>, override?: { on: boolean; t: number } | null): boolean;
export function whenLine(t: Trigger, opts?: { today?: string | null }): string;
export function ruleLine(rule: Pick<Rule, 'name' | 'when'>, opts?: { today?: string | null }): string;
export function fill(text: string, vars?: Record<string, unknown>): string;
export function sunTimes(dayMs: number, lat: number, lon: number, tzOffsetMin: number): { sunrise: number; sunset: number } | null;
export function nextFire(t: Trigger, after: number, opts?: { tz?: (ms: number) => number; where?: { lat: number; lon: number } | null }): number | null;
export function inWindow(hm: string, from: string, to: string): boolean;
export function compare(v: number, op: string, value: number): boolean;
export function matchNotification(t: Trigger, title: string | null, text: string | null): Record<string, string> | null;
