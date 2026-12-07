import { NextResponse } from 'next/server';
import { initializeApp, getApps } from 'firebase/app';
import { getDatabase, ref, get, update } from 'firebase/database';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { firebaseConfig } from '@/firebase/config';

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
const database = getDatabase(app);
const auth = getAuth(app);

let cachedHadirIds: { timestamp: number; hadirIds: Record<string, boolean> } | null = null;
const CACHE_TTL_MS = 60 * 1000;

async function ensureAuth() {
  if (!auth.currentUser) {
    try {
      await signInAnonymously(auth);
    } catch {
      // Abaikan jika anonymous auth tidak aktif; RTDB read tetap diizinkan
    }
  }
}

export async function GET() {
  try {
    const now = Date.now();
    if (cachedHadirIds && now - cachedHadirIds.timestamp < CACHE_TTL_MS) {
      return NextResponse.json({
        success: true,
        hadirIds: cachedHadirIds.hadirIds,
        cached: true,
      });
    }

    await ensureAuth();

    const [searchSnap, daftarHadirSnap] = await Promise.all([
      get(ref(database, 'settings/actors_search')).catch(() => null),
      get(ref(database, 'daftar_hadir')).catch(() => null),
    ]);

    const hadirIds: Record<string, boolean> = {};
    let searchHasAttendanceField = false;

    if (searchSnap && searchSnap.exists()) {
      const searchVal = searchSnap.val() || {};
      for (const [id, item] of Object.entries(searchVal as Record<string, any>)) {
        if (!item) continue;
        if (item.attendanceStatus !== undefined && item.attendanceStatus !== '') {
          searchHasAttendanceField = true;
        }
        if (String(item.attendanceStatus || '').toLowerCase() === 'hadir') {
          hadirIds[id] = true;
        }
      }
    }

    if (daftarHadirSnap && daftarHadirSnap.exists()) {
      const dhVal = daftarHadirSnap.val() || {};
      for (const [id, item] of Object.entries(dhVal as Record<string, any>)) {
        if (!item) continue;
        const st = String(item.status || '').toLowerCase();
        if (st === 'hadir') {
          hadirIds[id] = true;
        } else if (st && st !== 'hadir' && !searchHasAttendanceField) {
          delete hadirIds[id];
        }
      }
    }

    // Jika settings/actors_search belum pernah menyimpan attendanceStatus sama sekali,
    // lakukan pembacaan satu kali dari businessActors untuk menangkap status hadir lama (misal via scanner/batch).
    if (!searchHasAttendanceField) {
      const baSnap = await get(ref(database, 'businessActors')).catch(() => null);
      if (baSnap && baSnap.exists()) {
        const raw = baSnap.val() || {};
        const searchVal = (searchSnap && searchSnap.exists() ? searchSnap.val() : {}) || {};
        const backfillUpdates: Record<string, any> = {};

        for (const [id, actor] of Object.entries(raw as Record<string, any>)) {
          if (!actor) continue;
          const attStatus = String(actor.attendanceStatus || '').toLowerCase();
          if (attStatus === 'hadir') {
            hadirIds[id] = true;
          } else if (attStatus) {
            delete hadirIds[id];
          }

          if (searchVal[id] && actor.attendanceStatus) {
            backfillUpdates[`settings/actors_search/${id}/attendanceStatus`] = actor.attendanceStatus;
            if (actor.attendanceUpdatedAt) {
              backfillUpdates[`settings/actors_search/${id}/attendanceUpdatedAt`] = actor.attendanceUpdatedAt;
            }
            if (actor.attendanceUpdatedBy) {
              backfillUpdates[`settings/actors_search/${id}/attendanceUpdatedBy`] = actor.attendanceUpdatedBy;
            }
            if (actor.attendanceDate) {
              backfillUpdates[`settings/actors_search/${id}/attendanceDate`] = actor.attendanceDate;
            }
          }
        }

        if (Object.keys(backfillUpdates).length > 0) {
          update(ref(database), backfillUpdates).catch(() => {});
        }
      }
    }

    cachedHadirIds = { timestamp: now, hadirIds };
    return NextResponse.json({
      success: true,
      hadirIds,
      cached: false,
    });
  } catch (error: any) {
    console.error('[API Actors Attendance] Error:', error);
    return NextResponse.json(
      { success: false, hadirIds: {}, error: error?.message || 'Internal Error' },
      { status: 500 }
    );
  }
}
