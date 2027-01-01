-- One-request leaderboards.
--
-- The leaderboard page used to download every game, every game total and every
-- round entry (several 1000-row pages, in up to four dependent round trips)
-- and add them up in the browser. This function does the adding up and returns
-- one small JSON object.
--
-- It must stay in step with the browser fallback in
-- `fetchLeaderboardStatsFromTables` (src/lib/api/leaderboardStats.ts), which
-- is used when this function is missing. Rules shared by both:
--   * only active, non-ghost players are returned;
--   * with a season (basketball season id or a time window) only that season's
--     rounds count, and only settlements of games those rounds belong to;
--   * a Fight the Landlord round whose only loser lost exactly 3 is a See
--     Bottom Card payment: it moves points but is not a won or lost round.
--
-- Read-only and additive. SECURITY INVOKER, so row level security still applies.

create or replace function public.leaderboard_stats(
  p_game_type text default null,
  p_basketball_season_id bigint default null,
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
with params as (
  select (p_basketball_season_id is not null or p_from is not null) as is_season
),
season_rounds as materialized (
  select r.id, r.game_id
  from public.rounds r, params
  where params.is_season
    and r.game_type_id = p_game_type
    and (p_basketball_season_id is null or r.basketball_season_id = p_basketball_season_id)
    and (p_from is null or r.created_at >= p_from)
    and (p_to is null or r.created_at < p_to)
),
counted_games as materialized (
  select g.id, g.game_type_id, g.money_per_point_cents
  from public.games g, params
  where case
    when params.is_season then g.id in (select game_id from season_rounds)
    else p_game_type is null or g.game_type_id = p_game_type
  end
),
entries as materialized (
  select re.round_id, re.game_id, re.player_id, re.point_delta,
         g.game_type_id, g.money_per_point_cents
  from public.round_entries re
  join counted_games g on g.id = re.game_id
  cross join params
  where not params.is_season or re.round_id in (select id from season_rounds)
),
see_bottom_card_rounds as materialized (
  select round_id
  from entries
  where game_type_id = 'fight-the-landlord'
  group by round_id
  having count(*) filter (where point_delta < -0.005) = 1
     and count(*) filter (where point_delta > 0.005) > 0
     and abs(min(point_delta) + 3) < 0.005
),
round_stats as (
  select
    e.player_id,
    sum(e.point_delta) as total_points,
    count(*) filter (where s.round_id is null and e.point_delta > 0) as rounds_won,
    count(*) filter (where s.round_id is null and e.point_delta < 0) as rounds_lost,
    coalesce(sum(e.point_delta) filter (where s.round_id is null), 0) as played_points,
    bool_or(e.money_per_point_cents > 0) as played_money_round
  from entries e
  left join see_bottom_card_rounds s on s.round_id = e.round_id
  group by e.player_id
),
game_totals as (
  select game_id, player_id, sum(point_delta) as total
  from entries
  group by game_id, player_id
),
game_stats as (
  select player_id,
         count(*) filter (where total > 0) as games_won,
         count(*) filter (where total < 0) as games_lost
  from game_totals
  group by player_id
),
money as (
  select msp.player_id, sum(msp.amount_cents) as total_money_cents
  from public.money_settlement_players msp
  join public.money_settlements ms on ms.id = msp.settlement_id
  join counted_games g on g.id = ms.game_id
  group by msp.player_id
),
-- Without a season, players who joined a counted game are listed even before
-- their first round.
joined as (
  select distinct gp.player_id
  from public.game_players gp
  join counted_games g on g.id = gp.game_id
  cross join params
  where not params.is_season
)
select jsonb_build_object(
  'players', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id,
      'displayName', p.display_name,
      'familyId', p.family_id,
      'listed', rs.player_id is not null or m.player_id is not null or j.player_id is not null,
      'totalPoints', coalesce(rs.total_points, 0),
      'playedPoints', coalesce(rs.played_points, 0),
      'roundsWon', coalesce(rs.rounds_won, 0),
      'roundsLost', coalesce(rs.rounds_lost, 0),
      'gamesWon', coalesce(gs.games_won, 0),
      'gamesLost', coalesce(gs.games_lost, 0),
      'totalMoneyCents', coalesce(m.total_money_cents, 0),
      'playedMoneyRound', coalesce(rs.played_money_round, false)
    ) order by p.id)
    from public.players p
    left join round_stats rs on rs.player_id = p.id
    left join game_stats gs on gs.player_id = p.id
    left join money m on m.player_id = p.id
    left join joined j on j.player_id = p.id
    where p.is_active and not p.is_score_neutral_hidden
  ), '[]'::jsonb),
  'families', coalesce((
    select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name) order by f.name)
    from public.families f
  ), '[]'::jsonb)
);
$$;

grant execute on function public.leaderboard_stats(text, bigint, timestamptz, timestamptz)
  to anon, authenticated, service_role;
