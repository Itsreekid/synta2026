// Stable UUIDs match the disposable practice_rooms rows in seed.sql.
export const loadRoom = n => 'room-aaaaaaaa-aaaa-4aaa-8aaa-' + String(n).padStart(12, '0');
