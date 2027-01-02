import { supabase } from './supabase';
import type { WorldTime } from '../types/WorldTime';

export type LifeHistoryEvent = {
  id: number;
  kind: 'BIRTH' | 'DEATH';
  time: WorldTime;
  name: string;
  simulationId: string;
  generation: number;
  parents: string[];
  causes: string[] | null;
};

type Row = {
  id: number; simulation_id: string; name: string; generation: number;
  parent_simulation_ids: string[] | null; birth_time: WorldTime | null;
  death_time: WorldTime | null; death_causes: string[] | null;
};

/** The two independently sorted streams are merged so old deaths are not hidden by recent births. */
export async function loadLifeHistory(worldId: number, limit: number): Promise<{ events: LifeHistoryEvent[]; more: boolean }> {
  if (!supabase) throw new Error('データベースに接続できません。');
  const columns = 'id,simulation_id,name,generation,parent_simulation_ids,birth_time,death_time,death_causes';
  const client = supabase;
  const query = async (field: 'birth_time' | 'death_time') => {
    const rows: Row[] = [];
    // Keep each request below the server's row cap, even when loading older pages.
    while (rows.length <= limit) {
      const count = Math.min(100, limit + 1 - rows.length);
      const response = await client.from('creatures').select(columns)
        .eq('world_id', worldId).not(field, 'is', null)
        .order(`${field}->tick`, { ascending: false }).order('id', { ascending: false })
        .range(rows.length, rows.length + count - 1);
      if (response.error) throw response.error;
      const page = response.data as Row[];
      rows.push(...page);
      if (page.length < count) break;
    }
    return rows;
  };
  const [births, deaths] = await Promise.all([query('birth_time'), query('death_time')]);
  const event = (row: Row, kind: 'BIRTH' | 'DEATH'): LifeHistoryEvent => {
    const time = kind === 'BIRTH' ? row.birth_time : row.death_time;
    if (!time || !Number.isSafeInteger(time.tick) || !Number.isFinite(time.day)
      || !Number.isFinite(time.hour) || !Number.isFinite(time.minute)) {
      throw new Error('出生・死亡の記録に不正な時刻があります。');
    }
    return { id: row.id, kind, time, name: row.name, simulationId: row.simulation_id,
      generation: row.generation, parents: row.parent_simulation_ids ?? [], causes: row.death_causes };
  };
  const events = [
    ...births.map((row) => event(row, 'BIRTH')),
    ...deaths.map((row) => event(row, 'DEATH')),
  ].sort((a, b) => b.time.tick - a.time.tick || b.id - a.id || a.kind.localeCompare(b.kind));
  return { events: events.slice(0, limit), more: events.length > limit };
}
