import { NextRequest, NextResponse } from 'next/server';
import { initializeApp, getApps } from 'firebase/app';
import { getDatabase, ref, get } from 'firebase/database';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { firebaseConfig } from '@/firebase/config';

// Initialize Firebase App
const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
const database = getDatabase(app);
const auth = getAuth(app);

import { resolveRtRw, resolveKelurahan, resolveKecamatan, resolvePob, resolveActorDob, resolveActorPobDob, parsePobDob } from '@/lib/utils';

// In-memory cache for ultra-fast response & low network usage
interface CacheItem {
  timestamp: number;
  actors: any[];
}
let cachedActors: CacheItem | null = null;
const CACHE_TTL_MS = 30 * 1000; // 30 seconds in-memory cache for fast fresh edits

async function ensureAuth() {
  if (!auth.currentUser) {
    try {
      await signInAnonymously(auth);
    } catch {
      // Ignored: RTDB security rules permit public read for businessActors and settings
    }
  }
}

function extractCleanSurveyData(sd: any) {
  if (!sd || typeof sd !== 'object') return undefined;
  const clean: any = {
    hasSurvey: true,
    tanggalSurvey: sd.tanggalSurvey || '',
    status: sd.status || '',
    modalUsaha: sd.modalUsaha || '',
    omset: sd.omset || '',
    peralatan: sd.peralatan || '',
    rencanaPenggunaan: sd.rencanaPenggunaan || '',
    hasilSurvey: sd.hasilSurvey || '',
    bidangUsaha: sd.bidangUsaha || '',
    tahunBerdiri: sd.tahunBerdiri || '',
    izin: Array.isArray(sd.izin) ? sd.izin : (sd.izin ? [String(sd.izin)] : []),
    namaUsaha: sd.namaUsaha || '',
    alamatUsaha: sd.alamatUsaha || '',
    alamatRumah: sd.alamatRumah || '',
    noHp: sd.noHp || '',
    email: sd.email || '',
    sosmed: sd.sosmed || '',
  };

  if (sd.dtks) {
    clean.dtks = { masuk: Boolean(sd.dtks.masuk), jenis: sd.dtks.jenis || '' };
  }
  if (sd.hibah) {
    clean.hibah = { pernah: Boolean(sd.hibah.pernah), dariMana: sd.hibah.dariMana || '', tahun: sd.hibah.tahun || '' };
  }
  if (sd.pejabatData) {
    clean.pejabatData = sd.pejabatData;
  }
  return clean;
}

async function getLightweightActors(forceRefresh: boolean = false): Promise<any[]> {
  const now = Date.now();
  if (!forceRefresh && cachedActors && now - cachedActors.timestamp < CACHE_TTL_MS) {
    return cachedActors.actors;
  }

  await ensureAuth();

  // 1. First priority: Read from pre-indexed settings/actors_search
  const searchSnap = await get(ref(database, 'settings/actors_search')).catch(() => null);
  if (searchSnap && searchSnap.exists()) {
    const rawVal = searchSnap.val() || {};
    const sampleItems = Object.values(rawVal) as any[];
    if (sampleItems.length > 0) {
      const list = sampleItems.map(item => {
        const kel = resolveKelurahan(item);
        const kec = resolveKecamatan(item, kel);
        const rtRw = resolveRtRw(item);
        const pob = resolvePob(item);
        return {
          ...item,
          rtRw: (item.rtRw && item.rtRw !== '-') ? item.rtRw : (rtRw !== '-' ? rtRw : ''),
          kelurahan: (item.kelurahan && item.kelurahan !== '-') ? item.kelurahan : (kel !== '-' ? kel : ''),
          kecamatan: (item.kecamatan && item.kecamatan !== '-') ? item.kecamatan : (kec !== '-' ? kec : ''),
          pob: (item.pob && item.pob !== '-') ? item.pob : (pob !== '-' ? pob : ''),
        };
      });
      cachedActors = {
        timestamp: now,
        actors: list,
      };
      return list;
    }
  }

  // 2. Fallback: If settings/actors_search not populated yet, build from raw businessActors
  const businessActorsSnap = await get(ref(database, 'businessActors')).catch(() => null);
  if (!businessActorsSnap || !businessActorsSnap.exists()) {
    return cachedActors ? cachedActors.actors : [];
  }

  const rawVal = businessActorsSnap.val();
  const list: any[] = [];
  const searchIndexMap: Record<string, any> = {};

  for (const [id, a] of Object.entries(rawVal as Record<string, any>)) {
    if (!a) continue;

    // Filter valid status (same rules as actor-data/page.tsx)
    const s = a.status || '';
    const isCancelDinas =
      (s === 'verified_dinas' && a.hasilVerifikasiDinas === 'Tidak Lolos') ||
      Boolean(a.alasanCancelDinas);

    if (
      !['verified_actor', 'verified_dinas', 'bank_pending', 'lpj_pending', 'finish', 'dihapus_dinas'].includes(s) ||
      isCancelDinas
    ) {
      continue;
    }

    const resolvedKel = resolveKelurahan(a);
    const resolvedKec = resolveKecamatan(a, resolvedKel);
    const resolvedRt = resolveRtRw(a);
    const resolvedPob = resolvePob(a);

    const item = {
      id,
      fullName: a.fullName || '',
      businessName: a.businessName || '',
      address: a.address || '',
      businessLocation: a.businessLocation || '',
      coordinator: a.coordinator || '',
      nik: a.nik || '',
      noKK: a.noKK || '',
      phone: a.phone || '',
      status: a.status || '',
      businessCategory: a.businessCategory || '',
      petugasSurvey: a.petugasSurvey || (a.surveyData?.pejabatData?.petugas?.nama) || '',
      verifikatorDinas: a.verifikatorDinas || '',
      hasilVerifikasiDinas: a.hasilVerifikasiDinas || '',
      alasanCancelDinas: a.alasanCancelDinas || '',
      registrationCode: a.registrationCode || '',
      gender: a.gender || '',
      pob: (resolvedPob !== '-' ? resolvedPob : (a.pob || '')).toUpperCase(),
      dob: resolveActorDob(a),
      pobDob: resolveActorPobDob(a),
      rtRw: a.rtRw || a.rt_rw || (a.rt && a.rw ? `${a.rt}/${a.rw}` : a.rt || '') || (resolvedRt !== '-' ? resolvedRt : ''),
      kelurahan: (a.kelurahan || a.kel || a.desa || (resolvedKel !== '-' ? resolvedKel : '') || '').toUpperCase(),
      kecamatan: (a.kecamatan || a.kec || (resolvedKec !== '-' ? resolvedKec : '') || '').toUpperCase(),
      bankNumber: a.bankNumber || '',
      bankOwner: a.bankOwner || '',
      bankName: a.bankName || '',
      berkasDinasVerified: Boolean(a.berkasDinasVerified),
      readyForLPJ: Boolean(a.readyForLPJ),
      lpjNominal: a.lpjNominal || '',
      createdAt: a.createdAt || '',
      surveyData: extractCleanSurveyData(a.surveyData) || (a.surveyData ? { hasSurvey: true, tanggalSurvey: a.surveyData.tanggalSurvey || '' } : undefined),
      pejabatData: a.pejabatData || a.surveyData?.pejabatData || null,
      dikembalikanKeVerifikatorReason: a.dikembalikanKeVerifikatorReason || '',
      dikembalikanKeVerifikatorBy: a.dikembalikanKeVerifikatorBy || '',
      dikembalikanKeVerifikatorAt: a.dikembalikanKeVerifikatorAt || '',
      dikembalikanKePetugasReason: a.dikembalikanKePetugasReason || '',
      dikembalikanKePetugasBy: a.dikembalikanKePetugasBy || '',
      dikembalikanKePetugasAt: a.dikembalikanKePetugasAt || '',
      attendanceStatus: a.attendanceStatus || '',
      attendanceUpdatedAt: a.attendanceUpdatedAt || '',
      attendanceUpdatedBy: a.attendanceUpdatedBy || '',
      attendanceDate: a.attendanceDate || '',
      isReplaced: Boolean(a.isReplaced),
      statusPenggantian: a.statusPenggantian || '',
      replacementData: a.replacementData || null,
      ktpUri: typeof a.ktpUri === 'string' && !a.ktpUri.startsWith('data:') ? a.ktpUri : undefined,
      kkUri: typeof a.kkUri === 'string' && !a.kkUri.startsWith('data:') ? a.kkUri : undefined,
      nibUri: typeof a.nibUri === 'string' && !a.nibUri.startsWith('data:') ? a.nibUri : undefined,
    };

    list.push(item);
    searchIndexMap[id] = item;
  }

  // Self-heal settings/actors_search asynchronously
  import('firebase/database').then(({ set }) => {
    set(ref(database, 'settings/actors_search'), JSON.parse(JSON.stringify(searchIndexMap))).catch(() => {});
  });

  cachedActors = {
    timestamp: now,
    actors: list,
  };

  return list;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const query = (searchParams.get('q') || '').trim();
    const coordinator = (searchParams.get('coordinator') || '').trim().toUpperCase();
    const isAll = searchParams.get('all') === 'true';
    const isRefresh = searchParams.get('refresh') === 'true';

    const actors = await getLightweightActors(isRefresh);

    // If client requested full lightweight index for instant local searching
    if (isAll) {
      const results = coordinator
        ? actors.filter(item => String(item.coordinator || '').toUpperCase().trim() === coordinator)
        : actors;
      return NextResponse.json({
        success: true,
        count: results.length,
        results,
      });
    }

    if (!query) {
      return NextResponse.json({ success: true, count: 0, results: [] });
    }

    const lowerQuery = query.toLowerCase();
    const cleanDigits = query.replace(/[^0-9]/g, '');

    const filtered = actors.filter((item) => {
      // Coordinator filter if specified
      if (coordinator && String(item.coordinator || '').toUpperCase().trim() !== coordinator) {
        return false;
      }

      const fullName = String(item.fullName || '').toLowerCase();
      const businessName = String(item.businessName || '').toLowerCase();
      const address = String(item.address || '').toLowerCase();
      const coord = String(item.coordinator || '').toLowerCase();
      const nik = String(item.nik || '');
      const noKK = String(item.noKK || '');
      const phone = String(item.phone || '').replace(/[^0-9]/g, '');

      return (
        fullName.includes(lowerQuery) ||
        businessName.includes(lowerQuery) ||
        address.includes(lowerQuery) ||
        coord.includes(lowerQuery) ||
        (nik && nik.includes(query)) ||
        (noKK && noKK.includes(query)) ||
        (cleanDigits.length >= 3 && phone.includes(cleanDigits))
      );
    }).sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || '')));

    return NextResponse.json(
      {
        success: true,
        count: filtered.length,
        results: filtered,
      },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=120',
        },
      }
    );
  } catch (error: any) {
    console.error('Error in /api/actors/search:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Internal server error', results: [] },
      { status: 500 }
    );
  }
}
