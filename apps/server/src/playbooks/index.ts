import type { AnyPlaybook } from './types.js';
import { groupCoordination } from './group_coordination.js';
import { doctorAppointment } from './doctor_appointment.js';
import { automotiveService } from './automotive_service.js';

const REGISTRY = new Map<string, AnyPlaybook>();

function register(pb: AnyPlaybook): void {
  if (REGISTRY.has(pb.kind)) throw new Error(`Playbook already registered: ${pb.kind}`);
  REGISTRY.set(pb.kind, pb);
}

register(groupCoordination);
register(doctorAppointment);
register(automotiveService);

export function getPlaybook(kind: string): AnyPlaybook {
  const pb = REGISTRY.get(kind);
  if (!pb) throw new Error(`Unknown task kind: ${kind}`);
  return pb;
}

export function listPlaybookKinds(): readonly string[] {
  return Array.from(REGISTRY.keys());
}
