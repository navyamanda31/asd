-- supabase/realtime.sql
-- Enables Supabase Realtime broadcasting for the messages table.
--
-- Run this in the Supabase SQL editor ONCE, after schema.sql and policies.sql.
--
-- How Supabase Realtime works:
--   * Supabase streams WAL (write-ahead log) changes from Postgres.
--   * A table is "broadcastable" only if it's added to the
--     supabase_realtime publication.
--   * Subscribers get filtered by their RLS policies — meaning a client
--     only sees events on rows they're allowed to read. That's what makes
--     `filter: to_id=eq.<myId>` safe: another user's messages aren't even
--     visible to them at the subscription level.
--
-- Clients subscribe like this:
--
--   supabase
--     .channel('messages-for-me')
--     .on('postgres_changes',
--         { event: 'INSERT', schema: 'public', table: 'messages',
--           filter: `to_id=eq.${myUserId}` },
--         (payload) => addToChat(payload.new))
--     .subscribe();

alter publication supabase_realtime add table public.messages;

-- Optional: also broadcast rating events (useful for "you got a new rating!"
-- notifications). Uncomment if you want them.
-- alter publication supabase_realtime add table public.ratings;
