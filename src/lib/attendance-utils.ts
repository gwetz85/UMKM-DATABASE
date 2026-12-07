import { BusinessActor } from "@/app/lib/types";

export interface DaftarHadirRecord {
  actorId?: string;
  status?: string;
  updatedAt?: string;
  updatedBy?: string;
  attendanceDate?: string | null;
}

/**
 * Menentukan apakah pelaku usaha sudah dinyatakan Hadir di Daftar Hadir.
 * Menggabungkan data langsung dari actor (businessActors / actors_search),
 * live node daftar_hadir, serta fallback overlay dari API jika index belum tersinkron.
 */
export function isActorAttendanceHadir(
  actor: BusinessActor | null | undefined,
  daftarHadirMap?: Record<string, DaftarHadirRecord> | null,
  hadirOverlayIds?: Record<string, boolean> | null,
  preferDirectActorField: boolean = false
): boolean {
  if (!actor || !actor.id) return false;

  const directStatus = typeof actor.attendanceStatus === "string"
    ? actor.attendanceStatus.toLowerCase().trim()
    : "";
  const liveRecord = daftarHadirMap ? daftarHadirMap[actor.id] : undefined;
  const liveStatus = typeof liveRecord?.status === "string"
    ? liveRecord.status.toLowerCase().trim()
    : "";

  // Jika sumber berasal langsung dari real-time businessActors (misal filter koordinator),
  // field attendanceStatus pada actor sudah merupakan state terbaru.
  if (preferDirectActorField && directStatus) {
    if (liveStatus && liveRecord?.updatedAt && actor.attendanceUpdatedAt) {
      const liveTime = new Date(liveRecord.updatedAt).getTime();
      const actorTime = new Date(actor.attendanceUpdatedAt).getTime();
      if (!isNaN(liveTime) && !isNaN(actorTime) && liveTime > actorTime) {
        return liveStatus === "hadir";
      }
    }
    return directStatus === "hadir";
  }

  // Untuk data dari index (settings/actors_search), prioritaskan live node daftar_hadir jika lebih baru
  if (liveStatus) {
    if (directStatus && actor.attendanceUpdatedAt && liveRecord?.updatedAt) {
      const liveTime = new Date(liveRecord.updatedAt).getTime();
      const actorTime = new Date(actor.attendanceUpdatedAt).getTime();
      if (!isNaN(liveTime) && !isNaN(actorTime) && actorTime > liveTime) {
        return directStatus === "hadir";
      }
    }
    return liveStatus === "hadir";
  }

  if (directStatus) {
    return directStatus === "hadir";
  }

  if (hadirOverlayIds && hadirOverlayIds[actor.id]) {
    return true;
  }

  return false;
}
