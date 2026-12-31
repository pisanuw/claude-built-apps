-- Share-a-Deck: the first and only migration (SPEC section 5). It holds every table, trigger, function, grant and
-- policy of the app, because a migration after the first deploy needs the owner's yes. Applied by the Deploy workflow
-- (deploy/target.yml `supabase: true`) through `node platform/supabase-admin.mjs migrate share-a-deck`, then the schema
-- is exposed and check-schema runs. It creates, alters, grants and inserts only in app_share_a_deck; its functions read
-- auth.users, platform.admins and platform.profiles. It creates no extension. Written to run twice: an applied file
-- never changes.
--
-- What decides what:
--   * `people` and `decks` hold a person's rows, each with a foreign key to auth.users on delete cascade, row level
--     security and own-row policies; `reports` and `blocked_terms` have row level security on and no policy, so only
--     the security definer functions read or write them;
--   * `decks_guard`, a plain trigger function (it runs as the caller), tells an owner's write through the Data API
--     (current_user = 'authenticated') from a function's write (current_user = the migration role) and holds the
--     owner to title, topic, cards and source;
--   * `anon` has nothing in this schema but `usage` and `execute` on shared_deck, report_deck and count_play.
-- Every number here is a limit of src/core/limits.ts; test/schema.test.ts checks each one at the limit and past it.

create schema if not exists app_share_a_deck;
comment on schema app_share_a_deck is 'Share-a-Deck: saved guessing-game decks, shared links, reports and the kid-safe word list; dropping the schema retires the app.';

-- ---------------------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------------------

create table if not exists app_share_a_deck.people (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  adult_confirmed_at timestamptz,
  share_blocked_at timestamptz
);
comment on table app_share_a_deck.people is 'One row per person who used the app signed in: when they were first and last seen, whether they confirmed they are an adult, and whether an admin blocked their sharing. Written only by functions.';

create table if not exists app_share_a_deck.decks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null constraint decks_title_check check (char_length(title) between 1 and 60),
  topic text constraint decks_topic_check check (char_length(topic) <= 120),
  cards jsonb not null default '[]'::jsonb
    constraint decks_cards_check check (jsonb_typeof(cards) = 'array' and jsonb_array_length(cards) <= 200),
  source text not null constraint decks_source_check check (source in ('typed', 'pasted', 'generated', 'copied')),
  status text not null default 'ok' constraint decks_status_check check (status in ('ok', 'hidden')),
  hidden_reason text constraint decks_hidden_reason_check check (hidden_reason in ('reports', 'admin', 'term')),
  share_code text constraint decks_share_code_key unique
    constraint decks_share_code_check check (share_code ~ '^[23456789abcdefghjkmnpqrstuvwxyz]{12}$'),
  shared_at timestamptz,
  plays integer not null default 0 constraint decks_plays_check check (plays >= 0),
  last_played_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint decks_hidden_check check ((status = 'hidden') = (hidden_reason is not null)),
  constraint decks_shared_check check ((share_code is null) = (shared_at is null))
);
comment on table app_share_a_deck.decks is 'A saved deck. The owner writes title, topic, cards and source (decks_guard); the share code, status, plays and times are written only by the functions.';
create index if not exists decks_user_idx on app_share_a_deck.decks (user_id);

create table if not exists app_share_a_deck.reports (
  id uuid primary key default gen_random_uuid(),
  deck_id uuid not null references app_share_a_deck.decks(id) on delete cascade,
  reporter text not null constraint reports_reporter_check check (reporter ~ '^[0123456789abcdef]{64}$'),
  reason text not null constraint reports_reason_check check (reason in ('unsafe', 'personal_info', 'spam', 'other')),
  note text constraint reports_note_check check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  dismissed_at timestamptz,
  constraint reports_deck_reporter_key unique (deck_id, reporter)
);
comment on table app_share_a_deck.reports is 'A report on a shared deck: the reporter is sha256(device id || deck id), so one device''s reports on two decks cannot be linked; the note is cleared when the reports are dismissed or the deck restored. Read by admin_reports and admin_deck, written by report_deck.';

create table if not exists app_share_a_deck.blocked_terms (
  term text primary key
    constraint blocked_terms_term_check check (char_length(term) <= 80 and term ~ '^[abcdefghijklmnopqrstuvwxyz]+( [abcdefghijklmnopqrstuvwxyz]+)*$'),
  category text not null
    constraint blocked_terms_category_check check (category in ('profanity', 'hate', 'sexual', 'drugs', 'self_harm', 'violence'))
);
comment on table app_share_a_deck.blocked_terms is 'The kid-safe word list, normalised; seeded from src/core/blocklist.json below and changed only by the admin functions.';

alter table app_share_a_deck.people enable row level security;
alter table app_share_a_deck.decks enable row level security;
alter table app_share_a_deck.reports enable row level security;
alter table app_share_a_deck.blocked_terms enable row level security;

-- ---------------------------------------------------------------------------------------------------------------
-- Helpers, granted to no role: require_user, is_admin, require_admin, valid_cards, new_code, code_bytes and the
-- three steps of the kid-safe normaliser. Only the security definer functions below call them.
-- ---------------------------------------------------------------------------------------------------------------

create or replace function app_share_a_deck.require_user() returns uuid
language sql stable security definer set search_path = '' as $$
  select auth.uid()
$$;

create or replace function app_share_a_deck.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from platform.admins a where a.user_id = auth.uid())
$$;

create or replace function app_share_a_deck.require_admin() returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return app_share_a_deck.is_admin();
end $$;

-- The card rule: an array of at most 200 objects with a text `t` of 1 to 40 characters (not only spaces) and an
-- optional clue `h` of at most 60, and no other key. decks_guard repeats it in its own body (it runs as the caller).
create or replace function app_share_a_deck.valid_cards(cards jsonb) returns boolean
language plpgsql immutable security definer set search_path = '' as $$
declare
  c jsonb;
begin
  if cards is null or jsonb_typeof(cards) <> 'array' or jsonb_array_length(cards) > 200 then
    return false;
  end if;
  for c in select value from jsonb_array_elements(cards) loop
    if jsonb_typeof(c) <> 'object'
      or exists (select 1 from jsonb_object_keys(c) k where k not in ('t', 'h'))
      or jsonb_typeof(c -> 't') is distinct from 'string'
      or char_length(c ->> 't') not between 1 and 40
      or btrim(c ->> 't', E' \t\r\n') = ''
      or (c ? 'h' and (jsonb_typeof(c -> 'h') <> 'string' or char_length(c ->> 'h') > 60)) then
      return false;
    end if;
  end loop;
  return true;
end $$;

-- Fourteen random bytes from gen_random_uuid(): every byte but the sixth and the eighth (0-based 6 and 8), which hold
-- the version and the variant bits. A function of its own so that a test can replace it and force a collision.
create or replace function app_share_a_deck.code_bytes() returns bytea
language sql volatile security definer set search_path = '' as $$
  select substr(b, 1, 6) || substr(b, 8, 1) || substr(b, 10, 7) from (select uuid_send(gen_random_uuid()) as b) x
$$;

-- A 12-character share code from the 31-letter alphabet (no 0, 1, i, l or o). Bytes of 248 and above are skipped so
-- that each letter is equally likely; a code already in use is drawn again.
create or replace function app_share_a_deck.new_code() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  alphabet constant text := '23456789abcdefghjkmnpqrstuvwxyz';
  code_ text;
  b bytea;
  i integer;
  v integer;
begin
  loop
    code_ := '';
    while char_length(code_) < 12 loop
      b := app_share_a_deck.code_bytes();
      for i in 0 .. length(b) - 1 loop
        v := get_byte(b, i);
        if v < 248 and char_length(code_) < 12 then
          code_ := code_ || substr(alphabet, v % 31 + 1, 1);
        end if;
      end loop;
    end loop;
    exit when not exists (select 1 from app_share_a_deck.decks d where d.share_code = code_);
  end loop;
  return code_;
end $$;

-- The kid-safe normaliser (src/core/kidsafe.ts has the same steps in the same order; test/kidsafe-parity.test.ts
-- checks both on its fixtures in four fields). Steps 1 to 3: NFKD, the listed marks and the characters drawn as nothing
-- (Default_Ignorable_Code_Point, U+070F, U+FFF9 to U+FFFB and U+007F) removed (S3-3, R1.1-1), A to Z lowered. No database extension and no locale-dependent class or case mapping.
create or replace function app_share_a_deck.kid_plain(t text) returns text
language sql immutable security definer set search_path = '' as $$
  select translate(
    regexp_replace(normalize(coalesce(t, ''), NFKD), '[\u0300-\u036F\u1AB0-\u1AFF\u1DC0-\u1DFF\u20D0-\u20FF\uFE20-\uFE2F\u007F\u00AD\u034F\u061C\u070F\u115F-\u1160\u17B4-\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFB\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0000-\U000E0FFF]', '', 'g'),
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz')
$$;

-- Steps 4 and 5: the digits and symbols read as letters, everything outside a to z a space, one space between words.
create or replace function app_share_a_deck.kid_words(plain text) returns text
language sql immutable security definer set search_path = '' as $$
  select btrim(regexp_replace(translate(coalesce(plain, ''), '013457@$', 'oieastas'), '[^abcdefghijklmnopqrstuvwxyz]+', ' ', 'g'), ' ')
$$;

-- The phrases of blocklist.json's "allow" (ordinary words that hold a term, such as "root beer"; CR-1), each replaced
-- by its mask (only the words of its terms become '|', so a term overlapping the phrase's edge keeps its other words;
-- R1.F1-1), one phrase after another in a fixed order, before the terms are matched. Written by
-- scripts/gen-blocklist-sql.mjs; do not edit by hand.
-- BEGIN allow
create or replace function app_share_a_deck.kid_allow(words text) returns text
language plpgsql immutable security definer set search_path = '' as $$
declare
  phrases constant text[] := array[
    'killing myself laughing',
    'chinks in their armour',
    'cutting myself shaving',
    'je veux mourir de rire',
    'chink in their armour',
    'chinks in their armor',
    'chinks in your armour',
    'not going to kill you',
    'chink in their armor',
    'chink in your armour',
    'chinks in her armour',
    'chinks in his armour',
    'chinks in its armour',
    'chinks in our armour',
    'chinks in the armour',
    'chinks in your armor',
    'kill myself laughing',
    'quiero morir de risa',
    'want to die laughing',
    'blue footed boobies',
    'chink in her armour',
    'chink in his armour',
    'chink in its armour',
    'chink in our armour',
    'chink in the armour',
    'chink in your armor',
    'chinks in her armor',
    'chinks in his armor',
    'chinks in its armor',
    'chinks in my armour',
    'chinks in our armor',
    'chinks in the armor',
    'cortarme el cabello',
    'getting high scores',
    'william the bastard',
    'chink in her armor',
    'chink in his armor',
    'chink in its armor',
    'chink in my armour',
    'chink in our armor',
    'chink in the armor',
    'chinks in my armor',
    'cut myself shaving',
    'getting high marks',
    'red footed boobies',
    'chink in my armor',
    'cortarme las unas',
    'sex determination',
    'tapette a mouches',
    'will not kill you',
    'cortarme el pelo',
    'long tailed tits',
    'suicide squeezes',
    'tapette a souris',
    'get high scores',
    'sex chromosomes',
    'suicide sprints',
    'suicide squeeze',
    'chink of light',
    'get high marks',
    'masked boobies',
    'sex chromosome',
    'won t kill you',
    'bastard sword',
    'brown boobies',
    'horny lizards',
    'nazca boobies',
    'sex education',
    'spic and span',
    'wont kill you',
    'bastard file',
    'bearded tits',
    'crested tits',
    'ginger beers',
    'horny lizard',
    'oilseed rape',
    'sex hormones',
    'suicide runs',
    'des retards',
    'ginger beer',
    'horny toads',
    'les retards',
    'sans retard',
    'sex hormone',
    'willow tits',
    'birch beer',
    'great tits',
    'horny toad',
    'marsh tits',
    'root beers',
    'sex linked',
    'sex organs',
    'anal fins',
    'blue tits',
    'coal tits',
    'du retard',
    'en retard',
    'le retard',
    'root beer',
    'sex cells',
    'sex organ',
    'sex ratio',
    'un retard',
    'anal fin',
    'fag ends',
    'sex cell',
    'fag end'
  ];
  masks constant text[] := array[
    '| laughing',
    '| in their armour',
    '| shaving',
    '| de rire',
    '| in their armour',
    '| in their armor',
    '| in your armour',
    'not going to |',
    '| in their armor',
    '| in your armour',
    '| in her armour',
    '| in his armour',
    '| in its armour',
    '| in our armour',
    '| in the armour',
    '| in your armor',
    '| laughing',
    '| de risa',
    '| laughing',
    'blue footed |',
    '| in her armour',
    '| in his armour',
    '| in its armour',
    '| in our armour',
    '| in the armour',
    '| in your armor',
    '| in her armor',
    '| in his armor',
    '| in its armor',
    '| in my armour',
    '| in our armor',
    '| in the armor',
    '| el cabello',
    '| scores',
    'william the |',
    '| in her armor',
    '| in his armor',
    '| in its armor',
    '| in my armour',
    '| in our armor',
    '| in the armor',
    '| in my armor',
    '| shaving',
    '| marks',
    'red footed |',
    '| in my armor',
    '| las unas',
    '| determination',
    '| a mouches',
    'will not |',
    '| el pelo',
    'long tailed |',
    '| squeezes',
    '| a souris',
    '| scores',
    '| chromosomes',
    '| sprints',
    '| squeeze',
    '| of light',
    '| marks',
    'masked |',
    '| chromosome',
    'won t |',
    '| sword',
    'brown |',
    '| lizards',
    'nazca |',
    '| education',
    '| and span',
    'wont |',
    '| file',
    'bearded |',
    'crested |',
    'ginger |',
    '| lizard',
    'oilseed |',
    '| hormones',
    '| runs',
    'des |',
    'ginger |',
    '| toads',
    'les |',
    'sans |',
    '| hormone',
    'willow |',
    'birch |',
    'great |',
    '| toad',
    'marsh |',
    'root |',
    '| linked',
    '| organs',
    '| fins',
    'blue |',
    'coal |',
    'du |',
    'en |',
    'le |',
    'root |',
    '| cells',
    '| organ',
    '| ratio',
    'un |',
    '| fin',
    '| ends',
    '| cell',
    '| end'
  ];
  out_ text := coalesce(words, '');
  i integer;
begin
  for i in 1 .. array_length(phrases, 1) loop
    if strpos(out_, phrases[i]) > 0 then
      out_ := regexp_replace(out_, '(^| )' || phrases[i] || '(?= |$)', '\1' || masks[i], 'g');
    end if;
  end loop;
  return out_;
end $$;
-- END allow

-- The words, then the words with each run of one-letter words (a spelled-out word) joined in place four ways
-- (src/core/kidsafe.ts, haystack; R1.F2-1): whole ("c u t myself" -> "cut myself"); with its first letter kept apart
-- when that is a one-letter word, "a", "i", "y", "o", "e" or "u" ("what a s h i t" -> "what a shit"); with such a last
-- letter kept apart ("f u c k a" -> "fuck a"); with both kept apart. Each part is between spaces and the parts between
-- '|', so that no term spans two parts; a part the same as the one it was made from is left out. A term matches when
-- ' term ' occurs in it. One pass over the words, no look-behind, so it stays linear in the text.
create or replace function app_share_a_deck.kid_haystack(words text) returns text
language sql immutable security definer set search_path = '' as $$
  with tok as (
    select x.i, x.w, x.w ~ '^[abcdefghijklmnopqrstuvwxyz]$' as s, x.w ~ '^[aeiouy]$' as one
    from unnest(string_to_array(coalesce(words, ''), ' ')) with ordinality as x(w, i)
  ), nb as (
    select t.i, t.w,
      t.s and coalesce(lead(t.s) over o, false) as j,
      t.one and not coalesce(lag(t.s) over o, false) as kf,
      coalesce(lead(t.one) over o, false) and not coalesce(lead(t.s, 2) over o, false) as kl
    from tok t window o as (order by t.i)
  ), p as (
    select ' ' || coalesce(words, '') || ' ' as w,
      ' ' || coalesce(string_agg(nb.w || case when nb.j then '' else ' ' end, '' order by nb.i), ' ') as a,
      ' ' || coalesce(string_agg(nb.w || case when nb.j and not nb.kf then '' else ' ' end, '' order by nb.i), ' ') as f,
      ' ' || coalesce(string_agg(nb.w || case when nb.j and not nb.kl then '' else ' ' end, '' order by nb.i), ' ') as l,
      ' ' || coalesce(string_agg(nb.w || case when nb.j and not nb.kf and not nb.kl then '' else ' ' end, '' order by nb.i), ' ') as b
    from nb
  )
  select p.w
    || case when p.a <> p.w then '|' || p.a else '' end
    || case when p.f <> p.a then '|' || p.f else '' end
    || case when p.l <> p.a then '|' || p.l else '' end
    || case when p.f <> p.a and p.l <> p.a then '|' || p.b else '' end
  from p
$$;

-- The kid-safe check over every text a shared deck shows: the title, the topic note, each card and each clue. Its
-- answer is { ok, flags: [{ field, category }] }, the fields named "Title", "Topic note", "Card 7", "Card 7's clue",
-- in that order, the categories sorted, and 'link' for http, www. or an address. Granted to `authenticated` alone,
-- because decks_guard calls it as the caller; it reveals only the term list.
create or replace function app_share_a_deck.check_deck(title text, topic text, cards jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  flags jsonb;
begin
  with fields as (
    select 0::bigint as ord, 'Title'::text as field, check_deck.title as txt
    union all
    select 1, 'Topic note', check_deck.topic
    union all
    select 2 * c.i, 'Card ' || c.i, c.card ->> 't'
    from jsonb_array_elements(case when jsonb_typeof(check_deck.cards) = 'array' then check_deck.cards else '[]'::jsonb end) with ordinality as c(card, i)
    union all
    select 2 * c.i + 1, 'Card ' || c.i || '''s clue', c.card ->> 'h'
    from jsonb_array_elements(case when jsonb_typeof(check_deck.cards) = 'array' then check_deck.cards else '[]'::jsonb end) with ordinality as c(card, i)
  ), plain as (
    select f.ord, f.field, app_share_a_deck.kid_plain(f.txt) as p from fields f where f.txt is not null and f.txt <> ''
  ), hay as (
    select p.ord, p.field, p.p, app_share_a_deck.kid_haystack(app_share_a_deck.kid_allow(app_share_a_deck.kid_words(p.p))) as h from plain p
  ), hits as (
    select h.ord, h.field, b.category from hay h join app_share_a_deck.blocked_terms b on strpos(h.h, ' ' || b.term || ' ') > 0
    union
    select h.ord, h.field, 'link' from hay h
    where h.p ~ 'http|www\.|[abcdefghijklmnopqrstuvwxyz0123456789._%+-]+@[abcdefghijklmnopqrstuvwxyz0123456789-]+\.[abcdefghijklmnopqrstuvwxyz0123456789.-]+'
  )
  select coalesce(jsonb_agg(jsonb_build_object('field', x.field, 'category', x.category) order by x.ord, x.category collate "C"), '[]'::jsonb)
  into flags
  from (select distinct ord, field, category from hits) x;
  return jsonb_build_object('ok', flags = '[]'::jsonb, 'flags', flags);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- decks_guard: a plain trigger function (not security definer), so current_user is the caller. For `authenticated`
-- (an owner's write through the Data API) it refuses what SPEC section 5 says; inside the security definer
-- functions current_user is the migration role and every column passes. It calls no helper but check_deck, which
-- `authenticated` may execute.
-- ---------------------------------------------------------------------------------------------------------------

create or replace function app_share_a_deck.decks_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  me uuid := auth.uid();
  confirmed timestamptz;
  n integer;
  c jsonb;
  i integer := 0;
  content_changed boolean;
  chk jsonb;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.user_id is distinct from me then
      raise exception using errcode = 'P0001', message = 'read_only_column', detail = 'user_id';
    elsif new.status is distinct from 'ok' then
      raise exception using errcode = 'P0001', message = 'read_only_column', detail = 'status';
    elsif new.hidden_reason is not null then
      raise exception using errcode = 'P0001', message = 'read_only_column', detail = 'hidden_reason';
    elsif new.share_code is not null then
      raise exception using errcode = 'P0001', message = 'read_only_column', detail = 'share_code';
    elsif new.shared_at is not null then
      raise exception using errcode = 'P0001', message = 'read_only_column', detail = 'shared_at';
    elsif new.plays is distinct from 0 then
      raise exception using errcode = 'P0001', message = 'read_only_column', detail = 'plays';
    elsif new.last_played_at is not null then
      raise exception using errcode = 'P0001', message = 'read_only_column', detail = 'last_played_at';
    elsif new.created_at is distinct from now() then
      raise exception using errcode = 'P0001', message = 'read_only_column', detail = 'created_at';
    end if;
    new.updated_at := now();
    select p.adult_confirmed_at into confirmed from app_share_a_deck.people p where p.user_id = me;
    if confirmed is null then
      raise exception using errcode = 'P0001', message = 'adult_not_confirmed';
    end if;
    -- One person's inserts one at a time, so two at once cannot both be the 50th.
    perform pg_advisory_xact_lock(hashtextextended('app_share_a_deck.decks:' || me::text, 0));
    select count(*) into n from app_share_a_deck.decks d where d.user_id = me;
    if n >= 50 then
      raise exception using errcode = 'P0001', message = 'You have 50 saved decks. Delete one to save another.', hint = 'deck_limit';
    end if;
    content_changed := true;
  else
    if new.id is distinct from old.id then
      raise exception using errcode = 'P0001', message = 'read_only_column', detail = 'id';
    elsif new.user_id is distinct from old.user_id then
      raise exception using errcode = 'P0001', message = 'read_only_column', detail = 'user_id';
    elsif new.status is distinct from old.status then
      raise exception using errcode = 'P0001', message = 'read_only_column', detail = 'status';
    elsif new.hidden_reason is distinct from old.hidden_reason then
      raise exception using errcode = 'P0001', message = 'read_only_column', detail = 'hidden_reason';
    elsif new.share_code is distinct from old.share_code then
      raise exception using errcode = 'P0001', message = 'read_only_column', detail = 'share_code';
    elsif new.shared_at is distinct from old.shared_at then
      raise exception using errcode = 'P0001', message = 'read_only_column', detail = 'shared_at';
    elsif new.plays is distinct from old.plays then
      raise exception using errcode = 'P0001', message = 'read_only_column', detail = 'plays';
    elsif new.last_played_at is distinct from old.last_played_at then
      raise exception using errcode = 'P0001', message = 'read_only_column', detail = 'last_played_at';
    elsif new.created_at is distinct from old.created_at then
      raise exception using errcode = 'P0001', message = 'read_only_column', detail = 'created_at';
    end if;
    content_changed := new.title is distinct from old.title or new.topic is distinct from old.topic or new.cards is distinct from old.cards;
    if content_changed or new.source is distinct from old.source then
      new.updated_at := now();
    else
      new.updated_at := old.updated_at;
    end if;
  end if;

  -- The shape and the lengths, in this body (S2-2: never valid_cards, which no role may execute).
  if new.title is null or char_length(new.title) not between 1 and 60 or btrim(new.title, E' \t\r\n') = '' then
    raise exception using errcode = 'P0001', message = 'bad_deck', detail = 'Title';
  elsif new.topic is not null and char_length(new.topic) > 120 then
    raise exception using errcode = 'P0001', message = 'bad_deck', detail = 'Topic note';
  elsif new.cards is null or jsonb_typeof(new.cards) <> 'array' or jsonb_array_length(new.cards) > 200 then
    raise exception using errcode = 'P0001', message = 'bad_deck', detail = 'Cards';
  end if;
  for c in select value from jsonb_array_elements(new.cards) loop
    i := i + 1;
    if jsonb_typeof(c) <> 'object'
      or exists (select 1 from jsonb_object_keys(c) k where k not in ('t', 'h'))
      or jsonb_typeof(c -> 't') is distinct from 'string'
      or char_length(c ->> 't') not between 1 and 40
      or btrim(c ->> 't', E' \t\r\n') = '' then
      raise exception using errcode = 'P0001', message = 'bad_deck', detail = 'Card ' || i;
    elsif c ? 'h' and (jsonb_typeof(c -> 'h') <> 'string' or char_length(c ->> 'h') > 60) then
      raise exception using errcode = 'P0001', message = 'bad_deck', detail = 'Card ' || i || '''s clue';
    end if;
  end loop;

  -- A shared deck always passed the check at its last write (AC-12): an edit of its text is checked again. The
  -- refusal carries the failing fields and categories in its detail, as share_deck answers them (S3-2).
  if tg_op = 'UPDATE' and content_changed and old.share_code is not null then
    chk := app_share_a_deck.check_deck(new.title, new.topic, new.cards);
    if not (chk ->> 'ok')::boolean then
      if jsonb_path_exists(chk -> 'flags', '$[*] ? (@.category != "link")') then
        raise exception using errcode = 'P0001', message = 'not_kid_safe', detail = (chk -> 'flags')::text;
      else
        raise exception using errcode = 'P0001', message = 'bad_card', detail = (chk -> 'flags')::text;
      end if;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists decks_guard on app_share_a_deck.decks;
create trigger decks_guard before insert or update on app_share_a_deck.decks
  for each row execute function app_share_a_deck.decks_guard();

-- ---------------------------------------------------------------------------------------------------------------
-- Functions for a signed-in person. Each is security definer with an empty search_path and schema-qualified names,
-- takes the person from auth.uid(), and answers refusals as { ok: false, code }.
-- ---------------------------------------------------------------------------------------------------------------

-- Records that the person used the app: a row on the first call, last_seen moved at most once an hour (AC-7, AC-16).
create or replace function app_share_a_deck.touch_person() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_share_a_deck.require_user();
begin
  if me is null then
    return jsonb_build_object('ok', false, 'code', 'not_signed_in');
  end if;
  insert into app_share_a_deck.people as p (user_id, first_seen, last_seen) values (me, now(), now())
  on conflict (user_id) do update set last_seen = now() where p.last_seen < now() - interval '1 hour';
  return jsonb_build_object('ok', true);
end $$;

-- "I am 18 or older": kept once, the first time.
create or replace function app_share_a_deck.confirm_adult() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_share_a_deck.require_user();
  at_ timestamptz;
begin
  if me is null then
    return jsonb_build_object('ok', false, 'code', 'not_signed_in');
  end if;
  insert into app_share_a_deck.people as p (user_id, first_seen, last_seen, adult_confirmed_at) values (me, now(), now(), now())
  on conflict (user_id) do update set adult_confirmed_at = coalesce(p.adult_confirmed_at, now())
  returning p.adult_confirmed_at into at_;
  return jsonb_build_object('ok', true, 'adult_confirmed_at', at_);
end $$;

-- Shares one of the caller's decks: the same code on a second call, a new one after unshare_deck.
create or replace function app_share_a_deck.share_deck(deck_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_share_a_deck.require_user();
  d app_share_a_deck.decks;
  p app_share_a_deck.people;
  chk jsonb;
  code_ text;
  at_ timestamptz;
begin
  if me is null then
    return jsonb_build_object('ok', false, 'code', 'not_signed_in');
  end if;
  select * into d from app_share_a_deck.decks x where x.id = share_deck.deck_id and x.user_id = me for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_such_deck');
  end if;
  select * into p from app_share_a_deck.people x where x.user_id = me;
  if not found or p.adult_confirmed_at is null then
    return jsonb_build_object('ok', false, 'code', 'adult_not_confirmed');
  end if;
  if p.share_blocked_at is not null then
    return jsonb_build_object('ok', false, 'code', 'sharing_blocked');
  end if;
  if d.status = 'hidden' then
    return jsonb_build_object('ok', false, 'code', 'deck_hidden');
  end if;
  if jsonb_array_length(d.cards) < 5 then
    return jsonb_build_object('ok', false, 'code', 'too_few_cards');
  end if;
  chk := app_share_a_deck.check_deck(d.title, d.topic, d.cards);
  if not (chk ->> 'ok')::boolean then
    return jsonb_build_object('ok', false,
      'code', case when jsonb_path_exists(chk -> 'flags', '$[*] ? (@.category != "link")') then 'not_kid_safe' else 'bad_card' end,
      'fields', chk -> 'flags');
  end if;
  if d.share_code is not null then
    return jsonb_build_object('ok', true, 'share_code', d.share_code, 'shared_at', d.shared_at);
  end if;
  code_ := app_share_a_deck.new_code();
  update app_share_a_deck.decks x set share_code = code_, shared_at = now() where x.id = d.id returning x.shared_at into at_;
  return jsonb_build_object('ok', true, 'share_code', code_, 'shared_at', at_);
end $$;

-- Stops sharing: the code and the time are cleared, so the old link is dead and sharing again makes a new code.
create or replace function app_share_a_deck.unshare_deck(deck_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_share_a_deck.require_user();
begin
  if me is null then
    return jsonb_build_object('ok', false, 'code', 'not_signed_in');
  end if;
  update app_share_a_deck.decks x set share_code = null, shared_at = null where x.id = unshare_deck.deck_id and x.user_id = me;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_such_deck');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- A private copy of a shared deck in the caller's decks, with nothing of the first owner.
create or replace function app_share_a_deck.copy_shared_deck(code text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_share_a_deck.require_user();
  d app_share_a_deck.decks;
  p app_share_a_deck.people;
  n integer;
  new_id uuid;
begin
  if me is null then
    return jsonb_build_object('ok', false, 'code', 'not_signed_in');
  end if;
  if copy_shared_deck.code is null or copy_shared_deck.code !~ '^[23456789abcdefghjkmnpqrstuvwxyz]{12}$' then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select * into d from app_share_a_deck.decks x where x.share_code = copy_shared_deck.code;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if d.status = 'hidden' then
    return jsonb_build_object('ok', false, 'code', 'deck_hidden');
  end if;
  select * into p from app_share_a_deck.people x where x.user_id = me;
  if not found or p.adult_confirmed_at is null then
    return jsonb_build_object('ok', false, 'code', 'adult_not_confirmed');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('app_share_a_deck.decks:' || me::text, 0));
  select count(*) into n from app_share_a_deck.decks x where x.user_id = me;
  if n >= 50 then
    return jsonb_build_object('ok', false, 'code', 'deck_limit', 'message', 'You have 50 saved decks. Delete one to save another.');
  end if;
  if not app_share_a_deck.valid_cards(d.cards) then
    return jsonb_build_object('ok', false, 'code', 'bad_deck');
  end if;
  insert into app_share_a_deck.decks (user_id, title, topic, cards, source)
  values (me, left('Copy of ' || d.title, 60), d.topic, d.cards, 'copied')
  returning id into new_id;
  return jsonb_build_object('ok', true, 'deck_id', new_id);
end $$;

-- The caller's data as one JSON object (AC-16, AC-70).
create or replace function app_share_a_deck.export_my_data() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := app_share_a_deck.require_user();
begin
  if me is null then
    return jsonb_build_object('ok', false, 'code', 'not_signed_in');
  end if;
  return jsonb_build_object(
    'ok', true,
    'format', 'share-a-deck-export-1',
    'exported_at', now(),
    'person', (select jsonb_build_object('first_seen', p.first_seen, 'last_seen', p.last_seen,
        'adult_confirmed_at', p.adult_confirmed_at, 'share_blocked_at', p.share_blocked_at)
      from app_share_a_deck.people p where p.user_id = me),
    'decks', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title, 'topic', d.topic, 'cards', d.cards,
        'source', d.source, 'status', d.status, 'hidden_reason', d.hidden_reason, 'shared', d.share_code is not null,
        'share_code', d.share_code, 'shared_at', d.shared_at, 'plays', d.plays, 'last_played_at', d.last_played_at,
        'created_at', d.created_at, 'updated_at', d.updated_at) order by d.created_at, d.id)
      from app_share_a_deck.decks d where d.user_id = me), '[]'::jsonb));
end $$;

-- Deletes every deck of the caller (their reports go by cascade) and keeps the people row.
create or replace function app_share_a_deck.delete_my_data() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := app_share_a_deck.require_user();
  n integer;
begin
  if me is null then
    return jsonb_build_object('ok', false, 'code', 'not_signed_in');
  end if;
  with gone as (delete from app_share_a_deck.decks d where d.user_id = me returning 1)
  select count(*) into n from gone;
  return jsonb_build_object('ok', true, 'deleted', n);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Functions for anyone with a link (anon and authenticated)
-- ---------------------------------------------------------------------------------------------------------------

-- A shared deck's title, topic note, cards and plays, with nothing about its owner. An unknown, unshared or deleted
-- code gets the same answer.
create or replace function app_share_a_deck.shared_deck(code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  d app_share_a_deck.decks;
begin
  if shared_deck.code is null or shared_deck.code !~ '^[23456789abcdefghjkmnpqrstuvwxyz]{12}$' then
    return jsonb_build_object('status', 'not_found');
  end if;
  select * into d from app_share_a_deck.decks x where x.share_code = shared_deck.code;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if d.status = 'hidden' then
    return jsonb_build_object('status', 'hidden');
  end if;
  return jsonb_build_object('status', 'ok', 'title', d.title, 'topic', d.topic, 'cards', d.cards, 'plays', d.plays);
end $$;

-- A report on a shared deck. The third open report from distinct reporters hides it (counted with the deck's row
-- locked, so three at once hide it every time); a hidden deck takes no new report.
create or replace function app_share_a_deck.report_deck(code text, reporter text, reason text, note text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  d app_share_a_deck.decks;
  h text;
  n integer;
begin
  if report_deck.reporter is null or report_deck.reporter !~ '^[0123456789abcdefABCDEF]{16,64}$'
    or report_deck.reason is null or report_deck.reason not in ('unsafe', 'personal_info', 'spam', 'other')
    or (report_deck.note is not null and char_length(report_deck.note) > 200) then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if report_deck.code is null or report_deck.code !~ '^[23456789abcdefghjkmnpqrstuvwxyz]{12}$' then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select * into d from app_share_a_deck.decks x where x.share_code = report_deck.code for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if d.status = 'hidden' then
    return jsonb_build_object('ok', false, 'code', 'under_review');
  end if;
  h := encode(sha256(convert_to(translate(report_deck.reporter, 'ABCDEF', 'abcdef') || d.id::text, 'UTF8')), 'hex');
  insert into app_share_a_deck.reports (deck_id, reporter, reason, note)
  values (d.id, h, report_deck.reason, nullif(btrim(report_deck.note, E' \t\r\n'), ''))
  on conflict on constraint reports_deck_reporter_key do nothing;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'already_reported');
  end if;
  select count(*) into n from app_share_a_deck.reports r where r.deck_id = d.id and r.dismissed_at is null;
  if n >= 3 then
    update app_share_a_deck.decks x set status = 'hidden', hidden_reason = 'reports' where x.id = d.id;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- One more play of a shared deck; a call less than a second after the last counted one is ignored.
create or replace function app_share_a_deck.count_play(code text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  d app_share_a_deck.decks;
begin
  if count_play.code is null or count_play.code !~ '^[23456789abcdefghjkmnpqrstuvwxyz]{12}$' then
    return jsonb_build_object('ok', false);
  end if;
  select * into d from app_share_a_deck.decks x where x.share_code = count_play.code and x.status = 'ok' for update;
  if not found then
    return jsonb_build_object('ok', false);
  end if;
  if d.last_played_at is not null and d.last_played_at > now() - interval '1 second' then
    return jsonb_build_object('ok', true, 'counted', false);
  end if;
  update app_share_a_deck.decks x set plays = least(x.plays::bigint + 1, 2147483647)::integer, last_played_at = now() where x.id = d.id;
  return jsonb_build_object('ok', true, 'counted', true);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Admin functions: `authenticated` may execute them, and each refuses anyone not in platform.admins with not_admin.
-- ---------------------------------------------------------------------------------------------------------------

create or replace function app_share_a_deck.admin_users() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  rows_ jsonb;
begin
  if not app_share_a_deck.require_admin() then
    return jsonb_build_object('ok', false, 'code', 'not_admin');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('user_id', l.user_id, 'email', l.email, 'display_name', l.display_name,
      'first_seen', l.first_seen, 'last_seen', l.last_seen, 'share_blocked_at', l.share_blocked_at,
      'decks', l.decks, 'shared', l.shared) order by l.first_seen desc, l.user_id), '[]'::jsonb)
  into rows_
  from (
    select p.user_id, u.email::text as email,
      coalesce(nullif(pr.display_name, ''), u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name') as display_name,
      p.first_seen, p.last_seen, p.share_blocked_at,
      (select count(*) from app_share_a_deck.decks d where d.user_id = p.user_id)::integer as decks,
      (select count(*) from app_share_a_deck.decks d where d.user_id = p.user_id and d.share_code is not null)::integer as shared
    from app_share_a_deck.people p
      join auth.users u on u.id = p.user_id
      left join platform.profiles pr on pr.id = p.user_id
    order by p.first_seen desc, p.user_id
    limit 2000
  ) l;
  return jsonb_build_object('ok', true, 'users', rows_);
end $$;

create or replace function app_share_a_deck.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app_share_a_deck.require_admin() then
    return jsonb_build_object('ok', false, 'code', 'not_admin');
  end if;
  return jsonb_build_object('ok', true,
    'people', (select count(*) from app_share_a_deck.people),
    'new_7d', (select count(*) from app_share_a_deck.people p where p.first_seen > now() - interval '7 days'),
    'decks', (select count(*) from app_share_a_deck.decks),
    'shared', (select count(*) from app_share_a_deck.decks d where d.share_code is not null),
    'plays', (select coalesce(sum(d.plays), 0) from app_share_a_deck.decks d),
    'open_reports', (select count(*) from app_share_a_deck.reports r where r.dismissed_at is null));
end $$;

-- Every deck with open reports or hidden (S3-1 (a)): a deck hidden by a term, or whose reports were dismissed, can
-- still be found and restored.
create or replace function app_share_a_deck.admin_reports() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  rows_ jsonb;
begin
  if not app_share_a_deck.require_admin() then
    return jsonb_build_object('ok', false, 'code', 'not_admin');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('deck_id', l.id, 'title', l.title, 'cards', l.cards, 'status', l.status,
      'hidden_reason', l.hidden_reason, 'open_reports', l.open_reports, 'reasons', l.reasons, 'last_report', l.last_report,
      'owner_id', l.user_id, 'owner_email', l.owner_email, 'owner_sharing_blocked', l.blocked)
      order by l.open_reports desc, l.last_report desc nulls last, l.updated_at desc, l.id), '[]'::jsonb)
  into rows_
  from (
    select d.id, d.title, jsonb_array_length(d.cards) as cards, d.status, d.hidden_reason, d.user_id, d.updated_at,
      u.email::text as owner_email, (p.share_blocked_at is not null) as blocked,
      (select count(*) from app_share_a_deck.reports r where r.deck_id = d.id and r.dismissed_at is null)::integer as open_reports,
      (select coalesce(jsonb_agg(distinct r.reason), '[]'::jsonb) from app_share_a_deck.reports r where r.deck_id = d.id and r.dismissed_at is null) as reasons,
      (select max(r.created_at) from app_share_a_deck.reports r where r.deck_id = d.id and r.dismissed_at is null) as last_report
    from app_share_a_deck.decks d
      join auth.users u on u.id = d.user_id
      left join app_share_a_deck.people p on p.user_id = d.user_id
    where d.status = 'hidden'
      or exists (select 1 from app_share_a_deck.reports r where r.deck_id = d.id and r.dismissed_at is null)
    order by d.updated_at desc
    limit 1000
  ) l;
  return jsonb_build_object('ok', true, 'decks', rows_);
end $$;

-- One deck, hidden or not, with each open report's reason, note and time.
create or replace function app_share_a_deck.admin_deck(deck_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  d app_share_a_deck.decks;
begin
  if not app_share_a_deck.require_admin() then
    return jsonb_build_object('ok', false, 'code', 'not_admin');
  end if;
  select * into d from app_share_a_deck.decks x where x.id = admin_deck.deck_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  return jsonb_build_object('ok', true,
    'deck', jsonb_build_object('id', d.id, 'title', d.title, 'topic', d.topic, 'cards', d.cards, 'status', d.status,
      'hidden_reason', d.hidden_reason, 'shared', d.share_code is not null, 'plays', d.plays, 'owner_id', d.user_id,
      'created_at', d.created_at, 'updated_at', d.updated_at),
    'reports', coalesce((select jsonb_agg(jsonb_build_object('reason', r.reason, 'note', r.note, 'created_at', r.created_at)
        order by r.created_at, r.id)
      from app_share_a_deck.reports r where r.deck_id = d.id and r.dismissed_at is null), '[]'::jsonb));
end $$;

create or replace function app_share_a_deck.admin_hide_deck(deck_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not app_share_a_deck.require_admin() then
    return jsonb_build_object('ok', false, 'code', 'not_admin');
  end if;
  update app_share_a_deck.decks x set status = 'hidden', hidden_reason = 'admin' where x.id = admin_hide_deck.deck_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Makes a deck playable again and dismisses its open reports (their notes cleared), so it leaves the queue and three
-- new reporters are needed to hide it again.
create or replace function app_share_a_deck.admin_restore_deck(deck_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not app_share_a_deck.require_admin() then
    return jsonb_build_object('ok', false, 'code', 'not_admin');
  end if;
  update app_share_a_deck.decks x set status = 'ok', hidden_reason = null where x.id = admin_restore_deck.deck_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  update app_share_a_deck.reports r set dismissed_at = now(), note = null
  where r.deck_id = admin_restore_deck.deck_id and r.dismissed_at is null;
  return jsonb_build_object('ok', true);
end $$;

create or replace function app_share_a_deck.admin_delete_deck(deck_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not app_share_a_deck.require_admin() then
    return jsonb_build_object('ok', false, 'code', 'not_admin');
  end if;
  delete from app_share_a_deck.decks x where x.id = admin_delete_deck.deck_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Dismisses a deck's open reports and clears their notes; the deck's status stays as it is.
create or replace function app_share_a_deck.admin_dismiss_reports(deck_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  n integer;
begin
  if not app_share_a_deck.require_admin() then
    return jsonb_build_object('ok', false, 'code', 'not_admin');
  end if;
  with done as (
    update app_share_a_deck.reports r set dismissed_at = now(), note = null
    where r.deck_id = admin_dismiss_reports.deck_id and r.dismissed_at is null returning 1
  )
  select count(*) into n from done;
  return jsonb_build_object('ok', true, 'dismissed', n);
end $$;

-- Stops a person sharing: the mark, and every shared deck of theirs unshared, so their live links stop.
create or replace function app_share_a_deck.admin_block_sharing(user_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  n integer;
begin
  if not app_share_a_deck.require_admin() then
    return jsonb_build_object('ok', false, 'code', 'not_admin');
  end if;
  update app_share_a_deck.people p set share_blocked_at = coalesce(p.share_blocked_at, now()) where p.user_id = admin_block_sharing.user_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  with done as (
    update app_share_a_deck.decks d set share_code = null, shared_at = null
    where d.user_id = admin_block_sharing.user_id and d.share_code is not null returning 1
  )
  select count(*) into n from done;
  return jsonb_build_object('ok', true, 'unshared', n);
end $$;

-- Clears the mark; it shares nothing again.
create or replace function app_share_a_deck.admin_unblock_sharing(user_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not app_share_a_deck.require_admin() then
    return jsonb_build_object('ok', false, 'code', 'not_admin');
  end if;
  update app_share_a_deck.people p set share_blocked_at = null where p.user_id = admin_unblock_sharing.user_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Adds a term (normalised as the check reads text) and hides every shared deck that now fails, with hidden_reason
-- 'term' (a function's write: no owner check runs). A term with fewer than two letters from a to z is refused with
-- bad_term (S3-1 (b)): it would match nothing, or almost everything.
create or replace function app_share_a_deck.admin_add_blocked_term(term text, category text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  t text;
  n integer;
begin
  if not app_share_a_deck.require_admin() then
    return jsonb_build_object('ok', false, 'code', 'not_admin');
  end if;
  t := app_share_a_deck.kid_words(app_share_a_deck.kid_plain(admin_add_blocked_term.term));
  if admin_add_blocked_term.term is null or char_length(t) > 80 or char_length(replace(t, ' ', '')) < 2 then
    return jsonb_build_object('ok', false, 'code', 'bad_term');
  end if;
  if admin_add_blocked_term.category is null
    or admin_add_blocked_term.category not in ('profanity', 'hate', 'sexual', 'drugs', 'self_harm', 'violence') then
    return jsonb_build_object('ok', false, 'code', 'bad_category');
  end if;
  insert into app_share_a_deck.blocked_terms as b (term, category) values (t, admin_add_blocked_term.category)
  on conflict on constraint blocked_terms_pkey do nothing;
  with done as (
    update app_share_a_deck.decks d set status = 'hidden', hidden_reason = 'term'
    where d.share_code is not null and d.status = 'ok'
      and jsonb_path_exists(app_share_a_deck.check_deck(d.title, d.topic, d.cards) -> 'flags', '$[*] ? (@.category != "link")')
    returning 1
  )
  select count(*) into n from done;
  return jsonb_build_object('ok', true, 'term', t, 'hidden', n);
end $$;

create or replace function app_share_a_deck.admin_remove_blocked_term(term text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  t text;
begin
  if not app_share_a_deck.require_admin() then
    return jsonb_build_object('ok', false, 'code', 'not_admin');
  end if;
  t := app_share_a_deck.kid_words(app_share_a_deck.kid_plain(admin_remove_blocked_term.term));
  delete from app_share_a_deck.blocked_terms b where b.term = t;
  return jsonb_build_object('ok', true, 'term', t, 'removed', found);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Policies: own rows only. reports and blocked_terms have none.
-- ---------------------------------------------------------------------------------------------------------------

drop policy if exists people_select_own on app_share_a_deck.people;
create policy people_select_own on app_share_a_deck.people for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists decks_select_own on app_share_a_deck.decks;
create policy decks_select_own on app_share_a_deck.decks for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists decks_insert_own on app_share_a_deck.decks;
create policy decks_insert_own on app_share_a_deck.decks for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists decks_update_own on app_share_a_deck.decks;
create policy decks_update_own on app_share_a_deck.decks for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists decks_delete_own on app_share_a_deck.decks;
create policy decks_delete_own on app_share_a_deck.decks for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------------------------------------------
-- Grants. Everything is revoked first (the shared project may have default privileges), then only what section 5
-- names is granted.
-- ---------------------------------------------------------------------------------------------------------------

revoke all on schema app_share_a_deck from public, anon, authenticated;
revoke all on all tables in schema app_share_a_deck from public, anon, authenticated;
revoke all on all functions in schema app_share_a_deck from public, anon, authenticated;
grant usage on schema app_share_a_deck to anon, authenticated;

grant select on app_share_a_deck.people to authenticated;
grant select, insert, update, delete on app_share_a_deck.decks to authenticated;

grant execute on function app_share_a_deck.shared_deck(text) to anon, authenticated;
grant execute on function app_share_a_deck.report_deck(text, text, text, text) to anon, authenticated;
grant execute on function app_share_a_deck.count_play(text) to anon, authenticated;

grant execute on function app_share_a_deck.touch_person() to authenticated;
grant execute on function app_share_a_deck.confirm_adult() to authenticated;
grant execute on function app_share_a_deck.share_deck(uuid) to authenticated;
grant execute on function app_share_a_deck.unshare_deck(uuid) to authenticated;
grant execute on function app_share_a_deck.copy_shared_deck(text) to authenticated;
grant execute on function app_share_a_deck.export_my_data() to authenticated;
grant execute on function app_share_a_deck.delete_my_data() to authenticated;
grant execute on function app_share_a_deck.check_deck(text, text, jsonb) to authenticated;

grant execute on function app_share_a_deck.admin_users() to authenticated;
grant execute on function app_share_a_deck.admin_stats() to authenticated;
grant execute on function app_share_a_deck.admin_reports() to authenticated;
grant execute on function app_share_a_deck.admin_deck(uuid) to authenticated;
grant execute on function app_share_a_deck.admin_hide_deck(uuid) to authenticated;
grant execute on function app_share_a_deck.admin_restore_deck(uuid) to authenticated;
grant execute on function app_share_a_deck.admin_delete_deck(uuid) to authenticated;
grant execute on function app_share_a_deck.admin_dismiss_reports(uuid) to authenticated;
grant execute on function app_share_a_deck.admin_block_sharing(uuid) to authenticated;
grant execute on function app_share_a_deck.admin_unblock_sharing(uuid) to authenticated;
grant execute on function app_share_a_deck.admin_add_blocked_term(text, text) to authenticated;
grant execute on function app_share_a_deck.admin_remove_blocked_term(text) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- The kid-safe word list, from src/core/blocklist.json. Written by scripts/gen-blocklist-sql.mjs; do not edit by
-- hand (test/kidsafe-parity.test.ts checks that the file and this block agree word for word).
-- ---------------------------------------------------------------------------------------------------------------

-- BEGIN blocklist
insert into app_share_a_deck.blocked_terms (term, category) values
  ('fuck', 'profanity'),
  ('fucks', 'profanity'),
  ('fucked', 'profanity'),
  ('fucker', 'profanity'),
  ('fuckers', 'profanity'),
  ('fucking', 'profanity'),
  ('fuckin', 'profanity'),
  ('fuckface', 'profanity'),
  ('fuck off', 'profanity'),
  ('fuck you', 'profanity'),
  ('motherfucker', 'profanity'),
  ('motherfuckers', 'profanity'),
  ('motherfucking', 'profanity'),
  ('fck', 'profanity'),
  ('fuk', 'profanity'),
  ('fuq', 'profanity'),
  ('f ck', 'profanity'),
  ('f cking', 'profanity'),
  ('wtf', 'profanity'),
  ('stfu', 'profanity'),
  ('shit', 'profanity'),
  ('shits', 'profanity'),
  ('shitty', 'profanity'),
  ('shithead', 'profanity'),
  ('shitheads', 'profanity'),
  ('bullshit', 'profanity'),
  ('horseshit', 'profanity'),
  ('dipshit', 'profanity'),
  ('shite', 'profanity'),
  ('sh t', 'profanity'),
  ('bitch', 'profanity'),
  ('bitches', 'profanity'),
  ('bitchy', 'profanity'),
  ('b tch', 'profanity'),
  ('son of a bitch', 'profanity'),
  ('asshole', 'profanity'),
  ('assholes', 'profanity'),
  ('arsehole', 'profanity'),
  ('arseholes', 'profanity'),
  ('dumbass', 'profanity'),
  ('smartass', 'profanity'),
  ('badass', 'profanity'),
  ('bastard', 'profanity'),
  ('bastards', 'profanity'),
  ('cunt', 'profanity'),
  ('cunts', 'profanity'),
  ('twat', 'profanity'),
  ('twats', 'profanity'),
  ('wanker', 'profanity'),
  ('wankers', 'profanity'),
  ('bollocks', 'profanity'),
  ('dickhead', 'profanity'),
  ('dickheads', 'profanity'),
  ('douchebag', 'profanity'),
  ('douchebags', 'profanity'),
  ('cocksucker', 'profanity'),
  ('cocksuckers', 'profanity'),
  ('goddamn', 'profanity'),
  ('goddammit', 'profanity'),
  ('dammit', 'profanity'),
  ('damn it', 'profanity'),
  ('piss off', 'profanity'),
  ('pissed off', 'profanity'),
  ('jerk off', 'profanity'),
  ('screw you', 'profanity'),
  ('mierda', 'profanity'),
  ('joder', 'profanity'),
  ('jodido', 'profanity'),
  ('jodida', 'profanity'),
  ('cabron', 'profanity'),
  ('cabrona', 'profanity'),
  ('cabrones', 'profanity'),
  ('pendejo', 'profanity'),
  ('pendeja', 'profanity'),
  ('pendejos', 'profanity'),
  ('chingar', 'profanity'),
  ('chingada', 'profanity'),
  ('chingado', 'profanity'),
  ('chinga tu madre', 'profanity'),
  ('gilipollas', 'profanity'),
  ('hijo de puta', 'profanity'),
  ('hijoputa', 'profanity'),
  ('hijueputa', 'profanity'),
  ('carajo', 'profanity'),
  ('culero', 'profanity'),
  ('culera', 'profanity'),
  ('verga', 'profanity'),
  ('malparido', 'profanity'),
  ('puta', 'profanity'),
  ('putas', 'profanity'),
  ('puto', 'profanity'),
  ('putos', 'profanity'),
  ('me cago en', 'profanity'),
  ('merde', 'profanity'),
  ('putain', 'profanity'),
  ('connard', 'profanity'),
  ('connards', 'profanity'),
  ('connasse', 'profanity'),
  ('salaud', 'profanity'),
  ('salopard', 'profanity'),
  ('encule', 'profanity'),
  ('encules', 'profanity'),
  ('enfoire', 'profanity'),
  ('enfoires', 'profanity'),
  ('nique ta mere', 'profanity'),
  ('ta gueule', 'profanity'),
  ('ferme ta gueule', 'profanity'),
  ('va te faire foutre', 'profanity'),
  ('foutre', 'profanity'),
  ('bordel de merde', 'profanity'),
  ('branleur', 'profanity'),
  ('branleurs', 'profanity'),
  ('couilles', 'profanity'),
  ('nigger', 'hate'),
  ('niggers', 'hate'),
  ('nigga', 'hate'),
  ('niggas', 'hate'),
  ('sandnigger', 'hate'),
  ('chink', 'hate'),
  ('chinks', 'hate'),
  ('gook', 'hate'),
  ('gooks', 'hate'),
  ('spic', 'hate'),
  ('spics', 'hate'),
  ('wetback', 'hate'),
  ('wetbacks', 'hate'),
  ('beaner', 'hate'),
  ('beaners', 'hate'),
  ('kike', 'hate'),
  ('kikes', 'hate'),
  ('raghead', 'hate'),
  ('ragheads', 'hate'),
  ('towelhead', 'hate'),
  ('towelheads', 'hate'),
  ('paki', 'hate'),
  ('pakis', 'hate'),
  ('faggot', 'hate'),
  ('faggots', 'hate'),
  ('fag', 'hate'),
  ('fags', 'hate'),
  ('tranny', 'hate'),
  ('trannies', 'hate'),
  ('retard', 'hate'),
  ('retards', 'hate'),
  ('retarded', 'hate'),
  ('heil hitler', 'hate'),
  ('sieg heil', 'hate'),
  ('white power', 'hate'),
  ('gas the jews', 'hate'),
  ('maricon', 'hate'),
  ('maricones', 'hate'),
  ('marica', 'hate'),
  ('sudaca', 'hate'),
  ('sudacas', 'hate'),
  ('negrata', 'hate'),
  ('pede', 'hate'),
  ('pedes', 'hate'),
  ('tapette', 'hate'),
  ('tapettes', 'hate'),
  ('bougnoule', 'hate'),
  ('bougnoules', 'hate'),
  ('youpin', 'hate'),
  ('youpins', 'hate'),
  ('negre', 'hate'),
  ('negres', 'hate'),
  ('bicot', 'hate'),
  ('sale arabe', 'hate'),
  ('sale juif', 'hate'),
  ('sale noir', 'hate'),
  ('sex', 'sexual'),
  ('sexy', 'sexual'),
  ('sex tape', 'sexual'),
  ('porn', 'sexual'),
  ('porno', 'sexual'),
  ('pornography', 'sexual'),
  ('pornographic', 'sexual'),
  ('nude', 'sexual'),
  ('nudes', 'sexual'),
  ('nudity', 'sexual'),
  ('orgasm', 'sexual'),
  ('orgasms', 'sexual'),
  ('dildo', 'sexual'),
  ('dildos', 'sexual'),
  ('vibrator', 'sexual'),
  ('vibrators', 'sexual'),
  ('blowjob', 'sexual'),
  ('blow job', 'sexual'),
  ('handjob', 'sexual'),
  ('hand job', 'sexual'),
  ('boobs', 'sexual'),
  ('boobies', 'sexual'),
  ('tits', 'sexual'),
  ('titties', 'sexual'),
  ('masturbate', 'sexual'),
  ('masturbating', 'sexual'),
  ('masturbation', 'sexual'),
  ('rape', 'sexual'),
  ('raped', 'sexual'),
  ('rapist', 'sexual'),
  ('rapists', 'sexual'),
  ('raping', 'sexual'),
  ('molest', 'sexual'),
  ('molester', 'sexual'),
  ('molested', 'sexual'),
  ('pedophile', 'sexual'),
  ('paedophile', 'sexual'),
  ('pedo', 'sexual'),
  ('pedos', 'sexual'),
  ('paedo', 'sexual'),
  ('paedos', 'sexual'),
  ('pedophiles', 'sexual'),
  ('paedophiles', 'sexual'),
  ('pedophilia', 'sexual'),
  ('paedophilia', 'sexual'),
  ('pedophilie', 'sexual'),
  ('pedofilo', 'sexual'),
  ('pedofilos', 'sexual'),
  ('pedofila', 'sexual'),
  ('pedofilas', 'sexual'),
  ('pedofilia', 'sexual'),
  ('incest', 'sexual'),
  ('prostitute', 'sexual'),
  ('prostitutes', 'sexual'),
  ('whore', 'sexual'),
  ('whores', 'sexual'),
  ('slut', 'sexual'),
  ('sluts', 'sexual'),
  ('slutty', 'sexual'),
  ('anal', 'sexual'),
  ('milf', 'sexual'),
  ('bdsm', 'sexual'),
  ('horny', 'sexual'),
  ('erotic', 'sexual'),
  ('erotica', 'sexual'),
  ('strip club', 'sexual'),
  ('onlyfans', 'sexual'),
  ('threesome', 'sexual'),
  ('hentai', 'sexual'),
  ('cumshot', 'sexual'),
  ('jizz', 'sexual'),
  ('sexo', 'sexual'),
  ('follar', 'sexual'),
  ('folla', 'sexual'),
  ('follando', 'sexual'),
  ('polla', 'sexual'),
  ('pollas', 'sexual'),
  ('tetas', 'sexual'),
  ('chupapollas', 'sexual'),
  ('mamada', 'sexual'),
  ('puton', 'sexual'),
  ('pajero', 'sexual'),
  ('sexe', 'sexual'),
  ('salope', 'sexual'),
  ('salopes', 'sexual'),
  ('pute', 'sexual'),
  ('putes', 'sexual'),
  ('branler', 'sexual'),
  ('branlette', 'sexual'),
  ('fellation', 'sexual'),
  ('sodomie', 'sexual'),
  ('pornographie', 'sexual'),
  ('pornographique', 'sexual'),
  ('partouze', 'sexual'),
  ('violer', 'sexual'),
  ('niquer', 'sexual'),
  ('cocaine', 'drugs'),
  ('crack cocaine', 'drugs'),
  ('crackhead', 'drugs'),
  ('crackheads', 'drugs'),
  ('heroin', 'drugs'),
  ('meth', 'drugs'),
  ('methamphetamine', 'drugs'),
  ('crystal meth', 'drugs'),
  ('marijuana', 'drugs'),
  ('cannabis', 'drugs'),
  ('get high', 'drugs'),
  ('getting high', 'drugs'),
  ('lsd', 'drugs'),
  ('mdma', 'drugs'),
  ('ketamine', 'drugs'),
  ('fentanyl', 'drugs'),
  ('vodka', 'drugs'),
  ('whiskey', 'drugs'),
  ('whisky', 'drugs'),
  ('tequila', 'drugs'),
  ('beer', 'drugs'),
  ('beers', 'drugs'),
  ('booze', 'drugs'),
  ('drunk', 'drugs'),
  ('cocaina', 'drugs'),
  ('marihuana', 'drugs'),
  ('porro', 'drugs'),
  ('porros', 'drugs'),
  ('borracho', 'drugs'),
  ('borracha', 'drugs'),
  ('borrachera', 'drugs'),
  ('cerveza', 'drugs'),
  ('cervezas', 'drugs'),
  ('droga', 'drugs'),
  ('drogas', 'drugs'),
  ('drogarse', 'drugs'),
  ('emborracharse', 'drugs'),
  ('drogue', 'drugs'),
  ('drogues', 'drugs'),
  ('biere', 'drugs'),
  ('bieres', 'drugs'),
  ('ivre', 'drugs'),
  ('suicide', 'self_harm'),
  ('suicidal', 'self_harm'),
  ('kill yourself', 'self_harm'),
  ('kill myself', 'self_harm'),
  ('killing myself', 'self_harm'),
  ('kys', 'self_harm'),
  ('self harm', 'self_harm'),
  ('selfharm', 'self_harm'),
  ('cut myself', 'self_harm'),
  ('cutting myself', 'self_harm'),
  ('hang yourself', 'self_harm'),
  ('hang myself', 'self_harm'),
  ('slit wrists', 'self_harm'),
  ('slit my wrists', 'self_harm'),
  ('want to die', 'self_harm'),
  ('end my life', 'self_harm'),
  ('suicidio', 'self_harm'),
  ('suicidarse', 'self_harm'),
  ('suicidate', 'self_harm'),
  ('matate', 'self_harm'),
  ('quiero morir', 'self_harm'),
  ('me quiero morir', 'self_harm'),
  ('cortarme', 'self_harm'),
  ('suicider', 'self_harm'),
  ('se suicider', 'self_harm'),
  ('je veux mourir', 'self_harm'),
  ('tue toi', 'self_harm'),
  ('dismember', 'violence'),
  ('dismembered', 'violence'),
  ('dismemberment', 'violence'),
  ('disembowel', 'violence'),
  ('disemboweled', 'violence'),
  ('mutilate', 'violence'),
  ('mutilated', 'violence'),
  ('mutilation', 'violence'),
  ('school shooting', 'violence'),
  ('mass shooting', 'violence'),
  ('snuff film', 'violence'),
  ('kill you', 'violence'),
  ('gonna kill you', 'violence'),
  ('descuartizar', 'violence'),
  ('descuartizado', 'violence'),
  ('te voy a matar', 'violence'),
  ('mutilar', 'violence'),
  ('demembrer', 'violence'),
  ('je vais te tuer', 'violence'),
  ('egorger', 'violence'),
  ('egorge', 'violence')
on conflict (term) do nothing;
-- END blocklist
