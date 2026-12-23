// Mirrors supabase/migrations. Keeps table and column names checked at compile time.
type Table<Row, Optional extends keyof Row> = {
  Row: Row;
  Insert: Omit<Row, Optional> & Partial<Pick<Row, Optional>>;
  Update: Partial<Row>;
  Relationships: [];
};

type Task = {
  id: number; user_id: string; title: string; notes: string; priority: string; due_at: string | null;
  remind_at: string | null; reminded_at: string | null; completed_at: string | null; created_at: string; repeat: string | null;
};
type Goal = { id: number; user_id: string; date: string; title: string; done: boolean };
type Note = {
  id: number; user_id: string; kind: string; body: string; pinned: boolean;
  remind_at: string | null; reminded_at: string | null; created_at: string; updated_at: string;
};
type Event = { id: number; user_id: string; title: string; starts: string; ends: string; all_day: boolean; location: string };
type Feed = {
  id: number; user_id: string; name: string; url: string | null; host: string | null; ics: string;
  last_synced_at: string | null; last_error: string | null;
};
type Profile = {
  user_id: string; name: string; theme: string; units: string;
  location_name: string | null; latitude: number | null; longitude: number | null;
};

export type Database = {
  public: {
    Tables: {
      tasks: Table<Task, 'id' | 'user_id' | 'notes' | 'priority' | 'due_at' | 'remind_at' | 'reminded_at' | 'completed_at' | 'created_at' | 'repeat'>;
      goals: Table<Goal, 'id' | 'user_id' | 'done'>;
      notes: Table<Note, 'id' | 'user_id' | 'kind' | 'pinned' | 'remind_at' | 'reminded_at' | 'created_at' | 'updated_at'>;
      events: Table<Event, 'id' | 'user_id' | 'all_day' | 'location'>;
      feeds: Table<Feed, 'id' | 'user_id' | 'url' | 'host' | 'last_synced_at' | 'last_error'>;
      profiles: Table<Profile, 'name' | 'theme' | 'units' | 'location_name' | 'latitude' | 'longitude'>;
    };
    Views: Record<never, never>;
    Functions: Record<never, never>;
  };
};
