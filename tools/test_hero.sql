-- «Две души»: тестовый герой на проде. Уровень 20, 10000 здоровья, всё снаряжение класса на адской ступени.
-- Как применить:
--   1. В игре на проде создайте мир и начните игру (или возьмите свой мир): нужен код приглашения.
--   2. Выйдите из игры и подождите минуту, пока сервер выгрузит мир (иначе он затрёт правку).
--   3. Railway -> сервис Postgres -> Data -> Query: впишите код мира и слот ниже и выполните скрипт.
--      Слот: 0 - тот, кто создал мир, 1 - тот, кто вошёл по коду.
--   4. Railway -> сервис twosouls -> Restart: сервер читает базу только при запуске.
-- Вернуть обычного героя: удалите у него поле maxHp (тогда здоровье снова считается по классу и уровню).

WITH p AS (SELECT 'КОД_МИРА'::text AS code, 0 AS slot),
hero AS (
  SELECT w.id, p.slot, w.data -> 'save' -> 'players' -> p.slot AS h
  FROM worlds w JOIN p ON w.code = upper(p.code)
)
UPDATE worlds w
SET data = jsonb_set(w.data, ARRAY['save', 'players', hero.slot::text],
  hero.h || jsonb_build_object(
    'level', 20, 'xp', 0, 'hp', 10000, 'maxHp', 10000,
    'equipment', CASE hero.h ->> 'cls'
      WHEN 'knight' THEN '[{"slot":"sword","tier":2,"equipped":true},{"slot":"shield","tier":2,"equipped":true},{"slot":"armor","tier":2,"equipped":true}]'::jsonb
      ELSE '[{"slot":"staff","tier":2,"equipped":true},{"slot":"robe","tier":2,"equipped":true}]'::jsonb
    END))
FROM hero
WHERE w.id = hero.id AND hero.h IS NOT NULL AND hero.h <> 'null'::jsonb
RETURNING w.code, w.data -> 'save' -> 'players' -> hero.slot ->> 'name' AS hero, 'готово, перезапустите twosouls' AS next;
