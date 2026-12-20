import { neon } from '@neondatabase/serverless'
const sql=neon(process.env.DATABASE_URL)
await sql.transaction([
  sql`CREATE TABLE IF NOT EXISTS bingo_rooms(
    code text PRIMARY KEY, host text NOT NULL, expires timestamptz NOT NULL DEFAULT now()+interval '24 hours',
    count int NOT NULL DEFAULT 0, revision int NOT NULL DEFAULT 0,
    game jsonb NOT NULL DEFAULT '{"calls":[],"round":1,"ended":false,"won":[]}'::jsonb
  )`,
  sql`CREATE TABLE IF NOT EXISTS bingo_cards(
    code text NOT NULL REFERENCES bingo_rooms ON DELETE CASCADE,
    token text NOT NULL, id int NOT NULL, name text NOT NULL, card jsonb NOT NULL,
    PRIMARY KEY(code,token), UNIQUE(code,id), UNIQUE(code,card)
  )`,
  sql`CREATE OR REPLACE FUNCTION bingo_join(room_code text, player_token text, nickname text, candidate jsonb)
  RETURNS jsonb LANGUAGE plpgsql AS $$
  DECLARE
    room bingo_rooms;
    player bingo_cards;
  BEGIN
    SELECT * INTO room FROM bingo_rooms WHERE code=room_code AND expires>now() FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('error','Game not found. Check the code with your host.','status',404); END IF;
    SELECT * INTO player FROM bingo_cards WHERE code=room_code AND token=player_token;
    IF NOT FOUND THEN
      IF (room.game->>'ended')::boolean OR jsonb_array_length(room.game->'calls')>0 THEN
        RETURN jsonb_build_object('error','This round has started. Join before the next first call.');
      END IF;
      IF room.count>=750 THEN RETURN jsonb_build_object('error','This room is full.'); END IF;
      IF nickname='' THEN RETURN jsonb_build_object('error','Choose a nickname.'); END IF;
      UPDATE bingo_rooms SET count=count+1 WHERE code=room_code RETURNING * INTO room;
      INSERT INTO bingo_cards VALUES(room_code,player_token,room.count,nickname,candidate) RETURNING * INTO player;
    END IF;
    RETURN room.game || jsonb_build_object('revision',room.revision,'count',room.count,'player',
      jsonb_build_object('id',player.id,'name',player.name,'card',player.card));
  END $$`
])
console.log('Bingo database ready')
