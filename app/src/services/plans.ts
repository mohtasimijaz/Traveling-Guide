import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Transport } from '@/lib/fares';
import type { Interest, Plan } from '@/lib/planner';
import type { LatLng } from '@/lib/types';

const KEY = 'kg.plans.v1';
const MAX = 10;

/** The form behind a plan, kept so a saved plan can be swapped and re-planned later. */
export interface PlanForm {
  start: LatLng;
  startLabel: string;
  people: number;
  budget: number;
  startMin: number;
  /** Minutes after midnight; above 1440 when the day ends after midnight. */
  endMin: number;
  /** The plan's day, "2026-11-24" (older saved plans have none and mean today). */
  date?: string;
  interests: Interest[];
  transport: Transport;
  kmPerLitre?: number;
  /** How winding the roads are around the start, learnt from measured routes (see learnRoadFactor). */
  roadFactor?: number;
}

export interface SavedPlan {
  id: string;
  savedAt: string;
  form: PlanForm;
  plan: Plan;
}

/** Plans are kept on the phone only (they work offline and need no account). */
export async function loadPlans(): Promise<SavedPlan[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((p) => p && typeof p.id === 'string' && Array.isArray(p.plan?.stops) && p.form) : [];
  } catch {
    return [];
  }
}

export async function savePlan(form: PlanForm, plan: Plan): Promise<SavedPlan[]> {
  const entry: SavedPlan = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, savedAt: new Date().toISOString(), form, plan };
  const next = [entry, ...(await loadPlans())].slice(0, MAX);
  await AsyncStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export async function deletePlan(id: string): Promise<SavedPlan[]> {
  const next = (await loadPlans()).filter((p) => p.id !== id);
  await AsyncStorage.setItem(KEY, JSON.stringify(next));
  return next;
}
