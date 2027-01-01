import { z } from "npm:zod@4";
import {
  afterVerification,
  createVerifiedAdminClient,
  insertAuditLog,
  settle,
  startVerifiedAdminClient,
  unwrap,
  invalidRequestResponse,
  jsonResponse,
  methodNotAllowedResponse,
  serverErrorResponse,
} from "../_shared/admin.ts";
import { corsHeaders } from "../_shared/cors.ts";

const uuidSchema = z.string().uuid();

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_player"),
    password: z.string(),
    displayName: z.string().trim().min(1),
    familyName: z.string().trim().optional().nullable(),
  }),
  z.object({
    action: z.literal("rename_player"),
    password: z.string(),
    playerId: z.number().int().positive(),
    displayName: z.string().trim().min(1),
  }),
  z.object({
    action: z.literal("set_player_family"),
    password: z.string(),
    playerId: z.number().int().positive(),
    familyName: z.string().trim().nullable(),
  }),
  z.object({
    action: z.literal("delete_player"),
    password: z.string(),
    playerId: z.number().int().positive(),
  }),
  z.object({
    action: z.literal("create_game"),
    password: z.string(),
    gameTypeId: z.enum([
      "texas-holdem",
      "fight-the-landlord",
      "werewolves",
      "dixit",
      "basketball",
    ]),
    pointBasis: z.number().int().min(1),
    moneyPerPointCents: z.number().int().min(0),
    displayName: z.string().trim().optional(),
  }),
  z.object({
    action: z.literal("add_players_to_game"),
    password: z.string(),
    gameId: uuidSchema,
    playerIds: z.array(z.number().int().positive()).min(1),
  }),
  z.object({
    action: z.literal("update_game_settings"),
    password: z.string(),
    gameId: uuidSchema,
    displayName: z.string().trim().min(1),
    pointBasis: z.number().int().min(1),
    moneyPerPointCents: z.number().int().min(0),
  }),
  z.object({
    action: z.literal("toggle_game_player_lock"),
    password: z.string(),
    gameId: uuidSchema,
    gamePlayerId: uuidSchema,
    isLocked: z.boolean(),
  }),
  z.object({
    action: z.literal("remove_game_player"),
    password: z.string(),
    gameId: uuidSchema,
    gamePlayerId: uuidSchema,
  }),
  z.object({
    action: z.literal("delete_game"),
    password: z.string(),
    gameId: uuidSchema,
  }),
  z.object({
    action: z.literal("create_round"),
    password: z.string(),
    gameId: uuidSchema,
    gameTypeId: z.enum([
      "texas-holdem",
      "fight-the-landlord",
      "werewolves",
      "dixit",
      "basketball",
    ]),
    summaryText: z.string().trim().min(1),
    metadata: z.record(z.string(), z.unknown()).optional(),
    // OpenSkill-scored basketball rounds carry a "house" line in metadata
    // (basketballHousePointDelta) so that players + house = 0 exactly.
    // The house is OpenSkill's non-zero-sum Bayesian drift plus any
    // ghost-player share. It is never a player entry. Manual-input basketball
    // rounds have no house line and stay player-zero-sum.
    entries: z
      .array(
        z.object({
          playerId: z.number().int().positive(),
          pointDelta: z.float64(),
        }),
      )
      .min(2),
  }),
  z.object({
    action: z.literal("delete_round"),
    password: z.string(),
    gameId: uuidSchema,
    roundId: uuidSchema,
  }),
  z.object({
    action: z.literal("calculate_settlement"),
    password: z.string(),
    gameId: uuidSchema,
  }),
  z.object({
    action: z.literal("undo_settlement"),
    password: z.string(),
    gameId: uuidSchema,
  }),
  z.object({
    action: z.literal("rollover_basketball_season"),
    password: z.string(),
    force: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("toggle_player_score_neutral_hidden"),
    password: z.string(),
    playerId: z.number().int().positive(),
    isScoreNeutralHidden: z.boolean(),
  }),
  z.object({
    action: z.literal("save_basketball_team_preset"),
    password: z.string(),
    gameId: uuidSchema,
    teamAPlayerIds: z.array(z.number().int().positive()).min(1),
    teamBPlayerIds: z.array(z.number().int().positive()).min(1),
    teams: z.array(z.array(z.number().int().positive())).optional(),
    teamAWinProb: z.number().min(0).max(1).optional(),
  }),
]);

type AdminAction = z.infer<typeof actionSchema>;

type PlayerRow = {
  id: number;
  display_name: string;
  family_id: string | null;
  is_score_neutral_hidden?: boolean;
};

const SCORE_NEUTRAL_EPSILON = 0.01;
/**
 * Lineups a game keeps. The UI addresses them by letter (A, B, C …), so 26
 * keeps every single-letter lineup of a game re-appliable; only the 27th pick
 * starts evicting. Mirrored by `MAX_BASKETBALL_LINEUPS_PER_GAME` in the app.
 */
const MAX_BASKETBALL_TEAM_PRESETS = 26;

/**
 * Blast-radius bound on a scored basketball ledger line, not a correctness
 * check. One OpenSkill round moves an ordinal by single digits, so a scaled
 * delta is tens; the house line can stack a whole roster's worth of ghosts.
 * Anything past this is a broken or hostile client, never a real pickup game.
 */
const MAX_BASKETBALL_ROUND_POINT_DELTA = 1000;

function isNearZeroPointDelta(value: number): boolean {
  return Math.abs(value) <= SCORE_NEUTRAL_EPSILON;
}

async function fetchScoreNeutralHiddenPlayerIds(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  playerIds: number[],
): Promise<Set<number>> {
  if (playerIds.length === 0) {
    return new Set();
  }

  const { data, error } = await supabase
    .from("players")
    .select("id, is_score_neutral_hidden")
    .in("id", playerIds);

  if (error) {
    throw new Error(error.message);
  }

  return new Set(
    (data ?? [])
      .filter((row) => row.is_score_neutral_hidden === true)
      .map((row) => row.id as number),
  );
}

async function assertCanEnableScoreNeutralHidden(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  playerId: number,
) {
  const { data: openGames, error: openGamesError } = await supabase
    .from("games")
    .select("id")
    .eq("status", "open");

  if (openGamesError) {
    throw new Error(openGamesError.message);
  }

  const openGameIds = (openGames ?? []).map((game) => game.id as string);
  if (openGameIds.length === 0) {
    return;
  }

  const { count, error: roundEntriesError } = await supabase
    .from("round_entries")
    .select("id", { count: "exact", head: true })
    .eq("player_id", playerId)
    .in("game_id", openGameIds);

  if (roundEntriesError) {
    throw new Error(roundEntriesError.message);
  }

  if ((count ?? 0) > 0) {
    throw new Error(
      "Cannot enable ghost mode while this player has round history in an open game. Settle or clear those rounds first.",
    );
  }
}

function assertScoreNeutralRoundEntries(
  entries: Array<{ playerId: number; pointDelta: number }>,
  hiddenPlayerIds: Set<number>,
) {
  for (const entry of entries) {
    if (hiddenPlayerIds.has(entry.playerId) && !isNearZeroPointDelta(entry.pointDelta)) {
      throw new Error(
        "Ghost players must receive exactly zero points in every round.",
      );
    }
  }
}

function validateBasketballTeamRoster(
  teamAPlayerIds: number[],
  teamBPlayerIds: number[],
  unlockedPlayerIds: Set<number>,
) {
  if (teamAPlayerIds.length < 1 || teamBPlayerIds.length < 1) {
    throw new Error("Basketball teams require at least one player on each side.");
  }

  const teamASet = new Set<number>();
  const teamBSet = new Set<number>();

  for (const id of teamAPlayerIds) {
    if (!Number.isInteger(id)) {
      throw new Error("Basketball team metadata must use integer player ids.");
    }
    if (!unlockedPlayerIds.has(id)) {
      throw new Error("Basketball team metadata references a locked or missing player.");
    }
    teamASet.add(id);
  }

  for (const id of teamBPlayerIds) {
    if (!Number.isInteger(id)) {
      throw new Error("Basketball team metadata must use integer player ids.");
    }
    if (!unlockedPlayerIds.has(id)) {
      throw new Error("Basketball team metadata references a locked or missing player.");
    }
    teamBSet.add(id);
  }

  if (teamASet.size !== teamAPlayerIds.length) {
    throw new Error("Team A cannot list the same player twice.");
  }

  if (teamBSet.size !== teamBPlayerIds.length) {
    throw new Error("Team B cannot list the same player twice.");
  }

  for (const id of teamASet) {
    if (teamBSet.has(id)) {
      throw new Error("Basketball team metadata cannot place one player on both teams.");
    }
  }
}

type GamePlayerRow = {
  id: string;
  game_id: string;
  player_id: number;
  join_order: number;
  is_locked: boolean;
};

type GameRow = {
  id: string;
  game_type_id:
    | "texas-holdem"
    | "fight-the-landlord"
    | "werewolves"
    | "dixit"
    | "basketball";
  display_name: string;
  point_basis: number;
  money_per_point_cents: number;
  status: "open" | "settled";
};

type GamePointTotalRow = {
  game_id: string;
  game_player_id: string;
  player_id: number;
  point_total: number;
};

function unauthorizedResponse() {
  return jsonResponse({ error: "Invalid admin password" }, 401);
}

function formatDefaultGameName(gameTypeId: string) {
  const date = new Date().toISOString().slice(0, 10);
  const gameTypeName =
    gameTypeId === "fight-the-landlord"
      ? "Fight the Landlord"
      : gameTypeId === "werewolves"
        ? "Werewolves"
        : gameTypeId === "dixit"
          ? "Dixit"
          : gameTypeId === "basketball"
            ? "Basketball"
            : "Texas Hold'em";

  return `${gameTypeName} on ${date}`;
}

async function touchGame(supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"], gameId: string) {
  const { error } = await supabase
    .from("games")
    .update({})
    .eq("id", gameId);

  if (error) {
    throw new Error(error.message);
  }
}

/** Marks the game as changed and logs the write, together. */
async function finishGameWrite(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  gameId: string,
  audit: {
    eventType: string;
    entityType: string;
    entityId: string;
    payload: Record<string, unknown>;
  },
  { touch = true }: { touch?: boolean } = {},
) {
  const [touchResult, auditResult] = await Promise.all([
    settle(touch ? touchGame(supabase, gameId) : Promise.resolve()),
    settle(
      insertAuditLog(
        supabase,
        audit.eventType,
        audit.entityType,
        audit.entityId,
        audit.payload,
      ),
    ),
  ]);
  unwrap(touchResult);
  unwrap(auditResult);
}

async function getOrCreateFamilyId(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  familyName: string | null | undefined,
) {
  const normalizedFamilyName = familyName?.trim() ?? "";

  if (!normalizedFamilyName) {
    return null;
  }

  const { data: existingFamily, error: existingError } = await supabase
    .from("families")
    .select("id, name")
    .ilike("name", normalizedFamilyName)
    .limit(1)
    .maybeSingle();

  if (existingError) {
    throw new Error(existingError.message);
  }

  if (existingFamily) {
    return existingFamily.id;
  }

  const { data: createdFamily, error: createError } = await supabase
    .from("families")
    .insert({ name: normalizedFamilyName })
    .select("id")
    .single();

  if (createError) {
    throw new Error(createError.message);
  }

  return createdFamily.id;
}

async function requireGame(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  gameId: string,
) {
  const { data, error } = await supabase
    .from("games")
    .select("id, game_type_id, display_name, point_basis, money_per_point_cents, status")
    .eq("id", gameId)
    .single<GameRow>();

  if (error) {
    throw new Error(error.message);
  }

  return data;
}

async function requireGamePlayer(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  gamePlayerId: string,
) {
  const { data, error } = await supabase
    .from("game_players")
    .select("id, game_id, player_id, join_order, is_locked")
    .eq("id", gamePlayerId)
    .single<GamePlayerRow>();

  if (error) {
    throw new Error(error.message);
  }

  return data;
}

function minimizeTransfers(
  units: Array<{ id: string; label: string; amountCents: number }>,
) {
  const debtors = units
    .filter((unit) => unit.amountCents < 0)
    .map((unit) => ({
      id: unit.id,
      label: unit.label,
      remainingCents: Math.abs(unit.amountCents),
    }))
    .sort((left, right) => right.remainingCents - left.remainingCents);
  const creditors = units
    .filter((unit) => unit.amountCents > 0)
    .map((unit) => ({
      id: unit.id,
      label: unit.label,
      remainingCents: unit.amountCents,
    }))
    .sort((left, right) => right.remainingCents - left.remainingCents);

  const transfers: Array<{
    fromUnitId: string;
    toUnitId: string;
    amountCents: number;
  }> = [];

  let debtorIndex = 0;
  let creditorIndex = 0;

  while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
    const debtor = debtors[debtorIndex];
    const creditor = creditors[creditorIndex];
    const amountCents = Math.min(debtor.remainingCents, creditor.remainingCents);

    transfers.push({
      fromUnitId: debtor.id,
      toUnitId: creditor.id,
      amountCents,
    });

    debtor.remainingCents -= amountCents;
    creditor.remainingCents -= amountCents;

    if (debtor.remainingCents === 0) {
      debtorIndex += 1;
    }

    if (creditor.remainingCents === 0) {
      creditorIndex += 1;
    }
  }

  return transfers;
}

const RESERVED_DISPLAY_NAME = "Deleted Player";

async function handleCreatePlayer(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  action: Extract<AdminAction, { action: "create_player" }>,
) {
  const name = action.displayName.trim();
  if (name.toLowerCase() === RESERVED_DISPLAY_NAME.toLowerCase()) {
    throw new Error(`"${RESERVED_DISPLAY_NAME}" is a reserved name.`);
  }

  const familyId = await getOrCreateFamilyId(supabase, action.familyName);

  const { data, error } = await supabase
    .from("players")
    .insert({
      display_name: action.displayName.trim(),
      family_id: familyId,
    })
    .select("id, display_name, family_id")
    .single<PlayerRow>();

  if (error) {
    throw new Error(error.message);
  }

  await insertAuditLog(supabase, "create_player", "player", String(data.id), {
    display_name: data.display_name,
    family_id: data.family_id,
  });

  return jsonResponse({ player: data }, 201);
}

async function handleRenamePlayer(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  action: Extract<AdminAction, { action: "rename_player" }>,
) {
  const name = action.displayName.trim();
  if (name.toLowerCase() === RESERVED_DISPLAY_NAME.toLowerCase()) {
    throw new Error(`"${RESERVED_DISPLAY_NAME}" is a reserved name.`);
  }

  const { data, error } = await supabase
    .from("players")
    .update({
      display_name: name,
    })
    .eq("id", action.playerId)
    .select("id, display_name, family_id")
    .single<PlayerRow>();

  if (error) {
    throw new Error(error.message);
  }

  await insertAuditLog(supabase, "rename_player", "player", String(data.id), {
    display_name: data.display_name,
  });

  return jsonResponse({ player: data });
}

async function handleSetPlayerFamily(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  action: Extract<AdminAction, { action: "set_player_family" }>,
) {
  const familyId = await getOrCreateFamilyId(supabase, action.familyName);
  const { data, error } = await supabase
    .from("players")
    .update({
      family_id: familyId,
    })
    .eq("id", action.playerId)
    .select("id, display_name, family_id")
    .single<PlayerRow>();

  if (error) {
    throw new Error(error.message);
  }

  await insertAuditLog(
    supabase,
    "set_player_family",
    "player",
    String(action.playerId),
    {
      family_id: familyId,
      family_name: action.familyName?.trim() || null,
    },
  );

  return jsonResponse({ player: data });
}

async function handleTogglePlayerScoreNeutralHidden(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  action: Extract<AdminAction, { action: "toggle_player_score_neutral_hidden" }>,
) {
  if (action.isScoreNeutralHidden) {
    await assertCanEnableScoreNeutralHidden(supabase, action.playerId);
  }

  const { data, error } = await supabase
    .from("players")
    .update({
      is_score_neutral_hidden: action.isScoreNeutralHidden,
    })
    .eq("id", action.playerId)
    .select("id, display_name, family_id, is_score_neutral_hidden")
    .single<PlayerRow>();

  if (error) {
    throw new Error(error.message);
  }

  await insertAuditLog(
    supabase,
    "toggle_player_score_neutral_hidden",
    "player",
    String(data.id),
    {
      is_score_neutral_hidden: data.is_score_neutral_hidden ?? false,
    },
  );

  return jsonResponse({ player: data });
}

async function handleDeletePlayer(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  action: Extract<AdminAction, { action: "delete_player" }>,
) {
  const { data, error } = await supabase
    .from("players")
    .update({ is_active: false })
    .eq("id", action.playerId)
    .select("id, display_name")
    .single<PlayerRow>();

  if (error) {
    throw new Error(error.message);
  }

  await insertAuditLog(supabase, "delete_player", "player", String(data.id), {
    display_name: data.display_name,
  });

  return jsonResponse({ player: data });
}

async function handleCreateGame(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  action: Extract<AdminAction, { action: "create_game" }>,
) {
  const displayName =
    action.displayName?.trim() || formatDefaultGameName(action.gameTypeId);

  const pointBasis =
    action.gameTypeId === "dixit" || action.gameTypeId === "basketball"
      ? 1
      : action.pointBasis;

  const { data, error } = await supabase
    .from("games")
    .insert({
      game_type_id: action.gameTypeId,
      display_name: displayName,
      point_basis: pointBasis,
      money_per_point_cents: action.moneyPerPointCents,
    })
    .select("id, game_type_id, display_name, point_basis, money_per_point_cents, status")
    .single<GameRow>();

  if (error) {
    throw new Error(error.message);
  }

  await insertAuditLog(supabase, "create_game", "game", data.id, {
    display_name: data.display_name,
    game_type_id: data.game_type_id,
    point_basis: data.point_basis,
    money_per_point_cents: data.money_per_point_cents,
  });

  return jsonResponse({ game: data }, 201);
}

async function handleAddPlayersToGame(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  action: Extract<AdminAction, { action: "add_players_to_game" }>,
  verification: Promise<void>,
) {
  // Read-only lookups run alongside the password check; see handleCreateRound.
  const [gameResult, existingResult] = await afterVerification(
    verification,
    Promise.all([
      settle(requireGame(supabase, action.gameId)),
      settle(
        supabase
          .from("game_players")
          .select("id, player_id, join_order")
          .eq("game_id", action.gameId),
      ),
    ]),
  );
  const game = unwrap(gameResult);

  if (game.status !== "open") {
    throw new Error("Cannot add players to a settled game.");
  }

  const uniquePlayerIds = Array.from(new Set(action.playerIds));
  const { data: existingRows, error: existingError } = unwrap(existingResult);

  if (existingError) {
    throw new Error(existingError.message);
  }

  const existingPlayerIds = new Set(
    (existingRows ?? []).map((row) => row.player_id as number),
  );
  const currentMaxJoinOrder = (existingRows ?? []).reduce(
    (max, row) => Math.max(max, row.join_order as number),
    0,
  );

  const rowsToInsert = uniquePlayerIds
    .filter((playerId) => !existingPlayerIds.has(playerId))
    .map((playerId, index) => ({
      game_id: action.gameId,
      player_id: playerId,
      join_order: currentMaxJoinOrder + index + 1,
    }));

  if (rowsToInsert.length > 0) {
    const { error } = await supabase.from("game_players").insert(rowsToInsert);

    if (error) {
      throw new Error(error.message);
    }
  }

  await finishGameWrite(supabase, action.gameId, {
    eventType: "add_players_to_game",
    entityType: "game",
    entityId: action.gameId,
    payload: {
      added_player_ids: rowsToInsert.map((row) => row.player_id),
    },
  });

  return jsonResponse({
    addedPlayerIds: rowsToInsert.map((row) => row.player_id),
  });
}

async function handleUpdateGameSettings(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  action: Extract<AdminAction, { action: "update_game_settings" }>,
) {
  const game = await requireGame(supabase, action.gameId);

  if (game.status !== "open") {
    throw new Error("Cannot edit settings after settlement. Undo settlement first.");
  }

  const pointBasis =
    game.game_type_id === "dixit" || game.game_type_id === "basketball"
      ? 1
      : action.pointBasis;

  const { data, error } = await supabase
    .from("games")
    .update({
      display_name: action.displayName.trim(),
      point_basis: pointBasis,
      money_per_point_cents: action.moneyPerPointCents,
    })
    .eq("id", action.gameId)
    .select("id, game_type_id, display_name, point_basis, money_per_point_cents, status")
    .single<GameRow>();

  if (error) {
    throw new Error(error.message);
  }

  await insertAuditLog(
    supabase,
    "update_game_settings",
    "game",
    action.gameId,
    {
      display_name: data.display_name,
      point_basis: data.point_basis,
      money_per_point_cents: data.money_per_point_cents,
    },
  );

  return jsonResponse({ game: data });
}

async function handleToggleGamePlayerLock(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  action: Extract<AdminAction, { action: "toggle_game_player_lock" }>,
  verification: Promise<void>,
) {
  const [gameResult, gamePlayerResult] = await afterVerification(
    verification,
    Promise.all([
      settle(requireGame(supabase, action.gameId)),
      settle(requireGamePlayer(supabase, action.gamePlayerId)),
    ]),
  );
  const game = unwrap(gameResult);
  const gamePlayer = unwrap(gamePlayerResult);

  if (gamePlayer.game_id !== action.gameId) {
    throw new Error("Game player does not belong to the selected game.");
  }

  const { data, error } = await supabase
    .from("game_players")
    .update({ is_locked: action.isLocked })
    .eq("id", action.gamePlayerId)
    .select("id, game_id, player_id, join_order, is_locked")
    .single<GamePlayerRow>();

  if (error) {
    throw new Error(error.message);
  }

  await finishGameWrite(
    supabase,
    action.gameId,
    {
      eventType: "toggle_game_player_lock",
      entityType: "game_player",
      entityId: action.gamePlayerId,
      payload: { is_locked: data.is_locked },
    },
    { touch: game.status === "open" },
  );

  return jsonResponse({ gamePlayer: data });
}

async function handleRemoveGamePlayer(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  action: Extract<AdminAction, { action: "remove_game_player" }>,
  verification: Promise<void>,
) {
  const [gamePlayerResult, roundEntryResult] = await afterVerification(
    verification,
    Promise.all([
      settle(requireGamePlayer(supabase, action.gamePlayerId)),
      settle(
        supabase
          .from("round_entries")
          .select("id", { count: "exact", head: true })
          .eq("game_player_id", action.gamePlayerId),
      ),
    ]),
  );
  const gamePlayer = unwrap(gamePlayerResult);

  if (gamePlayer.game_id !== action.gameId) {
    throw new Error("Game player does not belong to the selected game.");
  }

  const { count: roundEntryCount, error: roundEntryError } =
    unwrap(roundEntryResult);

  if (roundEntryError) {
    throw new Error(roundEntryError.message);
  }

  if ((roundEntryCount ?? 0) > 0) {
    throw new Error("Cannot remove a player who already appears in round history.");
  }

  const { count: settlementCount, error: settlementError } = await supabase
    .from("money_settlement_players")
    .select("id, money_settlements!inner(game_id)", {
      count: "exact",
      head: true,
    })
    .eq("player_id", gamePlayer.player_id)
    .eq("money_settlements.game_id", action.gameId);

  if (settlementError) {
    throw new Error(settlementError.message);
  }

  if ((settlementCount ?? 0) > 0) {
    throw new Error("Cannot remove a player who is already part of this game's settlement.");
  }

  const { error } = await supabase
    .from("game_players")
    .delete()
    .eq("id", action.gamePlayerId);

  if (error) {
    throw new Error(error.message);
  }

  await finishGameWrite(supabase, action.gameId, {
    eventType: "remove_game_player",
    entityType: "game_player",
    entityId: action.gamePlayerId,
    payload: { player_id: gamePlayer.player_id },
  });

  return jsonResponse({ removedGamePlayerId: action.gamePlayerId });
}

async function handleDeleteGame(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  action: Extract<AdminAction, { action: "delete_game" }>,
) {
  await requireGame(supabase, action.gameId);

  const { data: deletedRows, error } = await supabase
    .from("games")
    .delete()
    .eq("id", action.gameId)
    .select("id");

  if (error) {
    throw new Error(error.message);
  }

  if (!deletedRows || deletedRows.length === 0) {
    throw new Error("Game not found or could not be deleted.");
  }

  await insertAuditLog(supabase, "delete_game", "game", action.gameId, {});

  return jsonResponse({ deletedGameId: action.gameId });
}

type BasketballTeamPresetRow = {
  id: string;
  game_id: string;
  label_number: number;
  team_a_player_ids: number[];
  team_b_player_ids: number[];
  teams: number[][] | null;
  team_a_win_prob: number | null;
  created_at: string;
};

async function handleSaveBasketballTeamPreset(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  action: Extract<AdminAction, { action: "save_basketball_team_preset" }>,
  verification: Promise<void>,
) {
  // Read-only lookups run together and alongside the password check; see
  // handleCreateRound.
  const [gameResult, gamePlayersResult, maxLabelResult] = await afterVerification(
    verification,
    Promise.all([
      settle(requireGame(supabase, action.gameId)),
      settle(
        supabase
          .from("game_players")
          .select("id, game_id, player_id, join_order, is_locked")
          .eq("game_id", action.gameId)
          .order("join_order", { ascending: true }),
      ),
      settle(
        supabase
          .from("basketball_team_presets")
          .select("label_number")
          .eq("game_id", action.gameId)
          .order("label_number", { ascending: false })
          .limit(1)
          .maybeSingle<{ label_number: number }>(),
      ),
    ]),
  );

  const game = unwrap(gameResult);

  if (game.game_type_id !== "basketball") {
    throw new Error("Team presets are only supported for basketball games.");
  }

  if (game.status !== "open") {
    throw new Error("Cannot save team presets on a settled game.");
  }

  const { data: gamePlayers, error: gamePlayersError } =
    unwrap(gamePlayersResult);

  if (gamePlayersError) {
    throw new Error(gamePlayersError.message);
  }

  const unlockedPlayerIds = new Set(
    ((gamePlayers ?? []) as GamePlayerRow[])
      .filter((row) => !row.is_locked)
      .map((row) => row.player_id),
  );

  validateBasketballTeamRoster(
    action.teamAPlayerIds,
    action.teamBPlayerIds,
    unlockedPlayerIds,
  );

  const { data: maxLabelRow, error: maxLabelError } = unwrap(maxLabelResult);

  if (maxLabelError) {
    throw new Error(maxLabelError.message);
  }

  const labelNumber = (maxLabelRow?.label_number ?? 0) + 1;

  const { data: inserted, error: insertError } = await supabase
    .from("basketball_team_presets")
    .insert({
      game_id: action.gameId,
      label_number: labelNumber,
      team_a_player_ids: action.teamAPlayerIds,
      team_b_player_ids: action.teamBPlayerIds,
      teams: action.teams ?? [action.teamAPlayerIds, action.teamBPlayerIds],
      team_a_win_prob: action.teamAWinProb ?? null,
    })
    .select(
      "id, game_id, label_number, team_a_player_ids, team_b_player_ids, teams, team_a_win_prob, created_at",
    )
    .single<BasketballTeamPresetRow>();

  if (insertError) {
    throw new Error(insertError.message);
  }

  const { data: presetRows, error: listError } = await supabase
    .from("basketball_team_presets")
    .select("id")
    .eq("game_id", action.gameId)
    .order("created_at", { ascending: false });

  if (listError) {
    throw new Error(listError.message);
  }

  const deletedPresetIds: string[] = [];
  const rows = presetRows ?? [];
  if (rows.length > MAX_BASKETBALL_TEAM_PRESETS) {
    const staleIds = rows
      .slice(MAX_BASKETBALL_TEAM_PRESETS)
      .map((row) => row.id as string);
    if (staleIds.length > 0) {
      const { error: deleteError } = await supabase
        .from("basketball_team_presets")
        .delete()
        .in("id", staleIds);
      if (deleteError) {
        throw new Error(deleteError.message);
      }
      deletedPresetIds.push(...staleIds);
    }
  }

  const [touchResult, auditResult] = await Promise.all([
    settle(touchGame(supabase, action.gameId)),
    settle(
      insertAuditLog(
        supabase,
        "save_basketball_team_preset",
        "game",
        action.gameId,
        {
          preset_id: inserted.id,
          label_number: inserted.label_number,
          deleted_preset_ids: deletedPresetIds,
          team_a_player_ids: inserted.team_a_player_ids,
          team_b_player_ids: inserted.team_b_player_ids,
          team_a_win_prob: inserted.team_a_win_prob,
        },
      ),
    ),
  ]);
  unwrap(touchResult);
  unwrap(auditResult);

  return jsonResponse({
    preset: {
      id: inserted.id,
      labelNumber: inserted.label_number,
      teamAPlayerIds: inserted.team_a_player_ids,
      teamBPlayerIds: inserted.team_b_player_ids,
      teams: Array.isArray(inserted.teams)
        ? inserted.teams
        : [inserted.team_a_player_ids, inserted.team_b_player_ids],
      teamAWinProb: inserted.team_a_win_prob,
      createdAt: inserted.created_at,
    },
    deletedPresetIds,
  });
}

async function handleCreateRound(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  action: Extract<AdminAction, { action: "create_round" }>,
  verification: Promise<void>,
) {
  // Independent read-only lookups run together (and alongside the password
  // check); each result is unwrapped where the sequential version read it, so
  // validation errors come out in the same order.
  const entryPlayerIds = action.entries.map((entry) => entry.playerId);
  const [gameResult, gamePlayersResult, hiddenPlayerIdsResult, existingRoundsResult] =
    await afterVerification(
      verification,
      Promise.all([
        settle(requireGame(supabase, action.gameId)),
        settle(
          supabase
            .from("game_players")
            .select("id, game_id, player_id, join_order, is_locked")
            .eq("game_id", action.gameId)
            .order("join_order", { ascending: true }),
        ),
        settle(fetchScoreNeutralHiddenPlayerIds(supabase, entryPlayerIds)),
        settle(
          supabase
            .from("rounds")
            .select("round_number")
            .eq("game_id", action.gameId)
            .order("round_number", { ascending: false })
            .limit(1),
        ),
      ]),
    );

  const game = unwrap(gameResult);

  if (game.status !== "open") {
    throw new Error("Cannot add a round to a settled game.");
  }

  if (game.game_type_id !== action.gameTypeId) {
    throw new Error("Round game type does not match the game.");
  }

  const entryTotal = action.entries.reduce(
    (sum, entry) => sum + entry.pointDelta,
    0,
  );

  // Manual-input basketball rounds are hand-entered and stay player-zero-sum
  // like every other game type; only OpenSkill-scored rounds carry a house line.
  const isScoredBasketballRound =
    action.gameTypeId === "basketball" && action.metadata?.manualInput !== true;

  if (isScoredBasketballRound) {
    // Scored basketball is not player-zero-sum: OpenSkill updates drift, and
    // ghost players keep no points, so the round balances only once the house
    // line is included.
    //
    // LIMITATION: this verifies the two client-supplied numbers are mutually
    // consistent, NOT that they are the correct OpenSkill result. The server
    // does not replay OpenSkill, so a client could submit any entries at all
    // as long as it sets houseDelta = -sum(entries). The magnitude bound below
    // is the only real cap on how wrong a round can be.
    const houseDelta = action.metadata?.["basketballHousePointDelta"];
    if (typeof houseDelta !== "number" || !Number.isFinite(houseDelta)) {
      throw new Error(
        "Scored basketball rounds must include basketballHousePointDelta in metadata.",
      );
    }
    if (Math.abs(entryTotal + houseDelta) > 0.01) {
      throw new Error(
        "Basketball round entries plus the house line must sum to zero.",
      );
    }
    // Sanity bound: a single OpenSkill round moves an ordinal by a few points,
    // so LEDGER_SCALE-sized deltas are tens, never hundreds. This does not
    // prove correctness, it just bounds the blast radius of a bad client.
    for (const entry of action.entries) {
      if (Math.abs(entry.pointDelta) > MAX_BASKETBALL_ROUND_POINT_DELTA) {
        throw new Error("Basketball round point delta is out of range.");
      }
    }
    if (Math.abs(houseDelta) > MAX_BASKETBALL_ROUND_POINT_DELTA) {
      throw new Error("Basketball house line is out of range.");
    }
  } else if (Math.abs(entryTotal) > 0.01) {
    throw new Error("Round entries must sum to zero.");
  }

  const { data: gamePlayers, error: gamePlayersError } =
    unwrap(gamePlayersResult);

  if (gamePlayersError) {
    throw new Error(gamePlayersError.message);
  }

  const unlockedGamePlayers = (gamePlayers ?? []).filter(
    (row) => !row.is_locked,
  ) as GamePlayerRow[];
  const uniqueEntryPlayerIds = new Set(entryPlayerIds);

  if (uniqueEntryPlayerIds.size !== action.entries.length) {
    throw new Error("Round entries must not repeat players.");
  }

  const hiddenPlayerIds = unwrap(hiddenPlayerIdsResult);
  assertScoreNeutralRoundEntries(action.entries, hiddenPlayerIds);

  const unlockedPlayerIds = new Set(
    unlockedGamePlayers.map((gamePlayer) => gamePlayer.player_id),
  );

  if (action.gameTypeId === "basketball") {
    for (const entryPlayerId of uniqueEntryPlayerIds) {
      if (!unlockedPlayerIds.has(entryPlayerId)) {
        throw new Error("Round entry references a non-participating player.");
      }
    }

    const metadata = action.metadata as Record<string, unknown> | undefined;
    const teamAPlayerIdsRaw = metadata?.teamAPlayerIds;
    const teamBPlayerIdsRaw = metadata?.teamBPlayerIds;

    const teamAPlayerIds = Array.isArray(teamAPlayerIdsRaw)
      ? teamAPlayerIdsRaw
      : [];
    const teamBPlayerIds = Array.isArray(teamBPlayerIdsRaw)
      ? teamBPlayerIdsRaw
      : [];

    if (teamAPlayerIds.length < 1 || teamBPlayerIds.length < 1) {
      throw new Error("Basketball rounds require at least one player on each team.");
    }

    const teamASet = new Set<number>();
    const teamBSet = new Set<number>();

    for (const id of teamAPlayerIds) {
      if (!Number.isInteger(id)) {
        throw new Error("Basketball team metadata must use integer player ids.");
      }
      if (!unlockedPlayerIds.has(id as number)) {
        throw new Error("Basketball team metadata references a locked or missing player.");
      }
      teamASet.add(id as number);
    }

    for (const id of teamBPlayerIds) {
      if (!Number.isInteger(id)) {
        throw new Error("Basketball team metadata must use integer player ids.");
      }
      if (!unlockedPlayerIds.has(id as number)) {
        throw new Error("Basketball team metadata references a locked or missing player.");
      }
      teamBSet.add(id as number);
    }

    for (const id of teamASet) {
      if (teamBSet.has(id)) {
        throw new Error("Basketball team metadata cannot place one player on both teams.");
      }
    }

    const roster = new Set<number>([...teamASet, ...teamBSet]);
    if (roster.size !== uniqueEntryPlayerIds.size) {
      throw new Error("Basketball entries must match team assignments exactly.");
    }
    for (const id of roster) {
      if (!uniqueEntryPlayerIds.has(id)) {
        throw new Error("Basketball entries must match team assignments exactly.");
      }
    }
  } else {
    if (unlockedGamePlayers.length !== action.entries.length) {
      throw new Error(
        "Round entries must include every unlocked player in the game exactly once.",
      );
    }
    for (const gamePlayer of unlockedGamePlayers) {
      if (!uniqueEntryPlayerIds.has(gamePlayer.player_id)) {
        throw new Error(
          "Round entries must include every unlocked player in the game exactly once.",
        );
      }
    }
  }

  const { data: existingRounds, error: existingRoundsError } =
    unwrap(existingRoundsResult);

  if (existingRoundsError) {
    throw new Error(existingRoundsError.message);
  }

  const nextRoundNumber = (existingRounds?.[0]?.round_number ?? 0) + 1;

  let basketballSeasonId: number | null = null;
  if (action.gameTypeId === "basketball") {
    const { data: activeSeasonId, error: seasonError } = await supabase.rpc(
      "ensure_basketball_season_active",
    );
    if (seasonError) {
      throw new Error(seasonError.message);
    }
    basketballSeasonId = Number(activeSeasonId);
  }

  const { data: round, error: roundError } = await supabase
    .from("rounds")
    .insert({
      game_id: action.gameId,
      round_number: nextRoundNumber,
      game_type_id: action.gameTypeId,
      basketball_season_id: basketballSeasonId,
      settings_snapshot: {
        pointBasis: game.point_basis,
        moneyPerPointCents: game.money_per_point_cents,
        metadata: action.metadata ?? {},
      },
      summary_text: action.summaryText,
    })
    .select("id, round_number")
    .single<{ id: string; round_number: number }>();

  if (roundError) {
    throw new Error(roundError.message);
  }

  const gamePlayerByPlayerId = new Map(
    unlockedGamePlayers.map((gamePlayer) => [gamePlayer.player_id, gamePlayer]),
  );
  const roundEntries = action.entries.map((entry) => {
    const gamePlayer = gamePlayerByPlayerId.get(entry.playerId);

    if (!gamePlayer) {
      throw new Error("Round entry references a non-participating player.");
    }

    return {
      round_id: round.id,
      game_id: action.gameId,
      game_player_id: gamePlayer.id,
      player_id: entry.playerId,
      point_delta: entry.pointDelta,
      metadata: action.metadata ?? {},
    };
  });

  const { error: roundEntriesError } = await supabase
    .from("round_entries")
    .insert(roundEntries);

  if (roundEntriesError) {
    throw new Error(roundEntriesError.message);
  }

  await finishGameWrite(supabase, action.gameId, {
    eventType: "create_round",
    entityType: "round",
    entityId: round.id,
    payload: {
      game_id: action.gameId,
      round_number: round.round_number,
      summary_text: action.summaryText,
    },
  });

  return jsonResponse({ roundId: round.id, roundNumber: round.round_number }, 201);
}

async function handleRolloverBasketballSeason(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  action: Extract<AdminAction, { action: "rollover_basketball_season" }>,
) {
  const rpcName = action.force
    ? "force_basketball_season_rollover"
    : "ensure_basketball_season_active";

  const { data: seasonId, error } = await supabase.rpc(rpcName);
  if (error) {
    throw new Error(error.message);
  }

  await insertAuditLog(
    supabase,
    "rollover_basketball_season",
    "basketball_season",
    String(seasonId),
    { force: Boolean(action.force) },
  );

  return jsonResponse({ activeSeasonId: Number(seasonId) });
}

async function handleDeleteRound(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  action: Extract<AdminAction, { action: "delete_round" }>,
  verification: Promise<void>,
) {
  const { count: settlementCount, error: settlementError } = unwrap(
    await afterVerification(
      verification,
      settle(
        supabase
          .from("money_settlements")
          .select("id", { count: "exact", head: true })
          .eq("game_id", action.gameId),
      ),
    ),
  );

  if (settlementError) {
    throw new Error(settlementError.message);
  }

  if ((settlementCount ?? 0) > 0) {
    throw new Error("Undo settlement before deleting rounds from this game.");
  }

  const { error } = await supabase
    .from("rounds")
    .delete()
    .eq("id", action.roundId)
    .eq("game_id", action.gameId);

  if (error) {
    throw new Error(error.message);
  }

  await finishGameWrite(supabase, action.gameId, {
    eventType: "delete_round",
    entityType: "round",
    entityId: action.roundId,
    payload: { game_id: action.gameId },
  });

  return jsonResponse({ deletedRoundId: action.roundId });
}

async function handleCalculateSettlement(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  action: Extract<AdminAction, { action: "calculate_settlement" }>,
) {
  const game = await requireGame(supabase, action.gameId);

  if (game.status !== "open") {
    throw new Error("Settlement already exists for this game.");
  }

  const { data: totals, error: totalsError } = await supabase
    .from("game_point_totals")
    .select("game_id, game_player_id, player_id, point_total")
    .eq("game_id", action.gameId);

  if (totalsError) {
    throw new Error(totalsError.message);
  }

  const typedTotals = (totals ?? []) as GamePointTotalRow[];

  if (typedTotals.length === 0) {
    throw new Error("Cannot settle a game with no players.");
  }

  const hiddenPlayerIds = await fetchScoreNeutralHiddenPlayerIds(
    supabase,
    typedTotals.map((row) => row.player_id),
  );

  for (const total of typedTotals) {
    if (
      hiddenPlayerIds.has(total.player_id) &&
      !isNearZeroPointDelta(Number(total.point_total))
    ) {
      throw new Error(
        "Cannot settle while a ghost player has non-zero points in this game.",
      );
    }
  }

  const settlingTotals = typedTotals.filter(
    (row) => !hiddenPlayerIds.has(row.player_id),
  );

  if (settlingTotals.length === 0) {
    throw new Error("Cannot settle a game with no scoring players.");
  }

  const isZeroMoneySettlement = game.money_per_point_cents === 0;

  if (!isZeroMoneySettlement) {
    const totalPoints = settlingTotals.reduce(
      (sum, total) => sum + Number(total.point_total),
      0,
    );

    if (Math.abs(totalPoints) > SCORE_NEUTRAL_EPSILON) {
      throw new Error("Game totals must sum to zero before settlement.");
    }
  }

  const { data: players, error: playersError } = await supabase
    .from("players")
    .select("id, display_name, family_id, is_score_neutral_hidden")
    .in(
      "id",
      settlingTotals.map((row) => row.player_id),
    );

  if (playersError) {
    throw new Error(playersError.message);
  }

  const typedPlayers = (players ?? []) as PlayerRow[];
  const playerById = new Map(typedPlayers.map((player) => [player.id, player]));

  const { data: families, error: familiesError } = await supabase
    .from("families")
    .select("id, name");

  if (familiesError) {
    throw new Error(familiesError.message);
  }

  const familyById = new Map(
    (families ?? []).map((family) => [family.id as string, family.name as string]),
  );

  let perPlayerImpacts: Array<{
    playerId: number;
    amountCents: number;
    displayName: string;
    familyId: string | null;
  }>;
  let groupedUnits: Array<{
    id: string;
    label: string;
    amountCents: number;
    playerIds: number[];
  }>;
  let transfersForInsert: ReturnType<typeof minimizeTransfers> = [];
  let groupedUnitsMapForTransfers: Map<
    string,
    { id: string; label: string; amountCents: number; playerIds: number[] }
  > = new Map();

  if (isZeroMoneySettlement) {
    perPlayerImpacts = settlingTotals.map((row) => ({
      playerId: row.player_id,
      amountCents: 0,
      displayName: playerById.get(row.player_id)?.display_name ?? String(row.player_id),
      familyId: playerById.get(row.player_id)?.family_id ?? null,
    }));
    groupedUnits = [];
  } else {
    const moneyPerPoint = game.money_per_point_cents;
    const rawAmounts = settlingTotals.map((row) => {
      const pointTotal = Number(row.point_total);
      const rawCents = pointTotal * moneyPerPoint;
      return {
        playerId: row.player_id,
        rawCents,
        displayName: playerById.get(row.player_id)?.display_name ?? String(row.player_id),
        familyId: playerById.get(row.player_id)?.family_id ?? null,
      };
    });

    const roundedCents = rawAmounts.map((r) => Math.round(r.rawCents));
    let sumRounded = roundedCents.reduce((s, c) => s + c, 0);

    if (sumRounded !== 0) {
      const indexed = rawAmounts
        .map((r, i) => ({
          index: i,
          rawCents: r.rawCents,
          rounded: roundedCents[i],
          fractionalError: Math.abs(r.rawCents - Math.round(r.rawCents)),
        }))
        .sort((a, b) => b.fractionalError - a.fractionalError);

      for (const { index } of indexed) {
        if (sumRounded === 0) break;
        const adjust = sumRounded > 0 ? -1 : 1;
        roundedCents[index] += adjust;
        sumRounded += adjust;
      }
    }

    perPlayerImpacts = rawAmounts.map((r, i) => ({
      playerId: r.playerId,
      amountCents: roundedCents[i],
      displayName: r.displayName,
      familyId: r.familyId,
    }));

    const groupedUnitsMap = new Map<
      string,
      {
        id: string;
        label: string;
        amountCents: number;
        playerIds: number[];
      }
    >();

    for (const playerImpact of perPlayerImpacts) {
      const groupedKey = playerImpact.familyId
        ? `family:${playerImpact.familyId}`
        : `player:${playerImpact.playerId}`;
      const existingUnit = groupedUnitsMap.get(groupedKey);

      if (existingUnit) {
        existingUnit.amountCents += playerImpact.amountCents;
        existingUnit.playerIds.push(playerImpact.playerId);
        continue;
      }

      groupedUnitsMap.set(groupedKey, {
        id: groupedKey,
        label: playerImpact.familyId
          ? familyById.get(playerImpact.familyId) ?? `Family ${playerImpact.familyId}`
          : playerImpact.displayName,
        amountCents: playerImpact.amountCents,
        playerIds: [playerImpact.playerId],
      });
    }

    groupedUnits = Array.from(groupedUnitsMap.values()).filter(
      (unit) => unit.amountCents !== 0,
    );
    transfersForInsert = minimizeTransfers(groupedUnits);
    groupedUnitsMapForTransfers = groupedUnitsMap;
  }

  const { data: settlement, error: settlementError } = await supabase
    .from("money_settlements")
    .insert({
      game_id: action.gameId,
      point_basis: game.point_basis,
      money_per_point_cents: game.money_per_point_cents,
      grouped_units: groupedUnits,
      totals_snapshot: perPlayerImpacts,
    })
    .select("id")
    .single<{ id: string }>();

  if (settlementError) {
    throw new Error(settlementError.message);
  }

  const { error: playerImpactsError } = await supabase
    .from("money_settlement_players")
    .insert(
      perPlayerImpacts.map((impact) => ({
        settlement_id: settlement.id,
        player_id: impact.playerId,
        amount_cents: impact.amountCents,
      })),
    );

  if (playerImpactsError) {
    throw new Error(playerImpactsError.message);
  }

  if (!isZeroMoneySettlement && transfersForInsert.length > 0) {
    const transferRows = transfersForInsert.map((transfer) => {
      const fromUnit = groupedUnitsMapForTransfers.get(transfer.fromUnitId);
      const toUnit = groupedUnitsMapForTransfers.get(transfer.toUnitId);

      if (!fromUnit || !toUnit) {
        throw new Error("Settlement unit lookup failed.");
      }

      return {
        settlement_id: settlement.id,
        from_player_id: fromUnit.playerIds.length === 1 ? fromUnit.playerIds[0] : null,
        to_player_id: toUnit.playerIds.length === 1 ? toUnit.playerIds[0] : null,
        family_label:
          fromUnit.playerIds.length > 1 || toUnit.playerIds.length > 1
            ? `${fromUnit.label} -> ${toUnit.label}`
            : null,
        amount_cents: transfer.amountCents,
      };
    });

    const { error: transfersError } = await supabase
      .from("money_transfers")
      .insert(transferRows);

    if (transfersError) {
      throw new Error(transfersError.message);
    }
  }

  const { error: gameUpdateError } = await supabase
    .from("games")
    .update({
      status: "settled",
      ended_at: new Date().toISOString(),
    })
    .eq("id", action.gameId);

  if (gameUpdateError) {
    throw new Error(gameUpdateError.message);
  }

  const transferCount = isZeroMoneySettlement ? 0 : transfersForInsert.length;
  await insertAuditLog(
    supabase,
    "calculate_settlement",
    "money_settlement",
    settlement.id,
    {
      game_id: action.gameId,
      transfers: transferCount,
    },
  );

  return jsonResponse({
    settlementId: settlement.id,
    groupedUnits,
    transfers: isZeroMoneySettlement ? [] : transfersForInsert,
    perPlayerImpacts,
  });
}

async function handleUndoSettlement(
  supabase: Awaited<ReturnType<typeof createVerifiedAdminClient>>["supabase"],
  action: Extract<AdminAction, { action: "undo_settlement" }>,
) {
  const { data: settlement, error: settlementError } = await supabase
    .from("money_settlements")
    .select("id")
    .eq("game_id", action.gameId)
    .maybeSingle<{ id: string }>();

  if (settlementError) {
    throw new Error(settlementError.message);
  }

  if (!settlement) {
    throw new Error("No settlement exists for this game.");
  }

  await insertAuditLog(
    supabase,
    "undo_settlement",
    "money_settlement",
    settlement.id,
    {
      game_id: action.gameId,
    },
  );

  const { error } = await supabase
    .from("money_settlements")
    .delete()
    .eq("id", settlement.id);

  if (error) {
    throw new Error(error.message);
  }

  const { error: gameUpdateError } = await supabase
    .from("games")
    .update({
      status: "open",
      ended_at: null,
    })
    .eq("id", action.gameId);

  if (gameUpdateError) {
    throw new Error(gameUpdateError.message);
  }

  return jsonResponse({ undoneSettlementId: settlement.id });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (request.method !== "POST") {
    return methodNotAllowedResponse();
  }

  try {
    const rawPayload = await request.json();
    const action = actionSchema.parse(rawPayload);
    const { supabase, verification } = await startVerifiedAdminClient(action);

    // The in-game writes run their read-only lookups while the password check
    // is in flight and write only after it passes. Every other action waits
    // for the check first.
    switch (action.action) {
      case "create_round":
        return await handleCreateRound(supabase, action, verification);
      case "save_basketball_team_preset":
        return await handleSaveBasketballTeamPreset(supabase, action, verification);
      case "add_players_to_game":
        return await handleAddPlayersToGame(supabase, action, verification);
      case "toggle_game_player_lock":
        return await handleToggleGamePlayerLock(supabase, action, verification);
      case "remove_game_player":
        return await handleRemoveGamePlayer(supabase, action, verification);
      case "delete_round":
        return await handleDeleteRound(supabase, action, verification);
    }
    await verification;

    switch (action.action) {
      case "create_player":
        return await handleCreatePlayer(supabase, action);
      case "rename_player":
        return await handleRenamePlayer(supabase, action);
      case "set_player_family":
        return await handleSetPlayerFamily(supabase, action);
      case "delete_player":
        return await handleDeletePlayer(supabase, action);
      case "toggle_player_score_neutral_hidden":
        return await handleTogglePlayerScoreNeutralHidden(supabase, action);
      case "create_game":
        return await handleCreateGame(supabase, action);
      case "update_game_settings":
        return await handleUpdateGameSettings(supabase, action);
      case "delete_game":
        return await handleDeleteGame(supabase, action);
      case "calculate_settlement":
        return await handleCalculateSettlement(supabase, action);
      case "undo_settlement":
        return await handleUndoSettlement(supabase, action);
      case "rollover_basketball_season":
        return await handleRolloverBasketballSeason(supabase, action);
      default:
        return jsonResponse({ error: "Unsupported action" }, 400);
    }
  } catch (error) {
    if (error instanceof z.ZodError) {
      return invalidRequestResponse(error);
    }

    if (error instanceof Error && error.name === "UnauthorizedError") {
      return unauthorizedResponse();
    }

    return serverErrorResponse(error);
  }
});
