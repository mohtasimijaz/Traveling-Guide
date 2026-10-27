import * as ImageManipulator from 'expo-image-manipulator';
import type { Category } from '@/lib/types';
import { requireSupabase } from './supabase';

export class NotSignedInError extends Error {
  constructor() {
    super('Sign in to contribute');
    this.name = 'NotSignedInError';
  }
}

async function currentUserId(): Promise<string> {
  const sb = requireSupabase();
  const { data } = await sb.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new NotSignedInError();
  return id;
}

export async function reportPrice(placeId: string, amount: number) {
  const sb = requireSupabase();
  await currentUserId();
  const { error } = await sb.from('price_reports').insert({ place_id: placeId, amount });
  if (error) throw error;
}

export async function ratePlace(placeId: string, rating: number, comment?: string) {
  const sb = requireSupabase();
  const userId = await currentUserId();
  const { error } = await sb
    .from('reviews')
    .upsert({ place_id: placeId, user_id: userId, rating, comment: comment?.trim() || null }, { onConflict: 'place_id,user_id' });
  if (error) throw error;
}

export type ProblemKind = 'closed' | 'hours' | 'location' | 'other';

export async function reportProblem(placeId: string, kind: ProblemKind, message?: string) {
  const sb = requireSupabase();
  await currentUserId();
  const { error } = await sb.from('place_feedback').insert({ place_id: placeId, kind, message: message?.trim() || null });
  if (error) throw error;
}

export async function submitPlace(input: { name: string; category: Category; lat: number; lng: number; notes?: string }) {
  const sb = requireSupabase();
  await currentUserId();
  const { error } = await sb.from('place_submissions').insert({
    name: input.name.trim(),
    category: input.category,
    lat: input.lat,
    lng: input.lng,
    notes: input.notes?.trim() || null,
  });
  if (error) throw error;
}

/** Resizes to 1280 px wide JPEG (~150–250 KB) so thousands of photos fit the free storage tier. */
export async function uploadPlacePhoto(placeId: string, localUri: string) {
  const sb = requireSupabase();
  const userId = await currentUserId();
  const resized = await ImageManipulator.manipulateAsync(localUri, [{ resize: { width: 1280 } }], {
    compress: 0.7,
    format: ImageManipulator.SaveFormat.JPEG,
  });
  const blob = await (await fetch(resized.uri)).arrayBuffer();
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error: upErr } = await sb.storage.from('place-photos').upload(path, blob, { contentType: 'image/jpeg' });
  if (upErr) throw upErr;
  const { error } = await sb.from('photos').insert({ place_id: placeId, storage_path: path });
  if (error) throw error;
}

export interface Review {
  rating: number;
  comment: string | null;
  createdAt: string;
  author: string;
}

export async function listReviews(placeId: string): Promise<Review[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('reviews')
    .select('rating, comment, created_at, profiles(display_name)')
    .eq('place_id', placeId)
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) throw error;
  return (data ?? []).map((r: any) => ({
    rating: r.rating,
    comment: r.comment,
    createdAt: r.created_at,
    author: (Array.isArray(r.profiles) ? r.profiles[0]?.display_name : r.profiles?.display_name) || 'Visitor',
  }));
}

/** Approved photos for a place, as public URLs. */
export async function listPhotos(placeId: string): Promise<string[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('photos')
    .select('storage_path')
    .eq('place_id', placeId)
    .eq('status', 'approved')
    .order('created_at', { ascending: false })
    .limit(10);
  if (error) throw error;
  return (data ?? []).map((r: { storage_path: string }) => sb.storage.from('place-photos').getPublicUrl(r.storage_path).data.publicUrl);
}
