// Omple la base de dades de prova (prova.db), la que fa servir "bun run dev". Ús:  bun run prova
// Es pot tornar a executar: només hi afegeix el que falta. No s'executa mai sobre cap altra base de dades.
if (!/(^|\/)prova\.db$/.test(process.env.DB_PATH ?? "")) {
  console.error("Només per a la base de dades de prova: bun run prova");
  process.exit(1);
}
const { auth, createUserWithTempPassword, db, DEMO_EMAIL } = await import("./auth");
await import("./social");   // crea les taules d'amics
await import("./pomodoro");

const CONTRASENYA = "natxos-de-prova";
const ctx = await auth.$context;
async function compte(correu: string, nom: string, admin = false) {
  const hiEs = await ctx.internalAdapter.findUserByEmail(correu);
  if (hiEs) return { id: hiEs.user.id, nou: false };
  const { user } = await createUserWithTempPassword(correu, nom, admin);
  await ctx.internalAdapter.updatePassword(user.id, await ctx.password.hash(CONTRASENYA));
  await ctx.internalAdapter.updateUser(user.id, { mustChangePassword: false });
  return { id: user.id, nou: true };
}

const DIA = 86_400_000, MINUT = 60_000;
const ETIQUETES = ["estudiar", "llegir", "projecte", ""];
const plat = db.query<null, [string, string, number, number, string, number | null]>(
  "INSERT INTO timer (userId, label, startedAt, endedAt, food, rating) VALUES (?, ?, ?, ?, ?, ?)");
// un o dos plats al dia durant dos mesos (amb algun dia buit), sempre els mateixos
function plats(id: string, llavor: number) {
  for (let d = 1; d <= 60; d++) {
    if ((d + llavor) % 5 === 0) continue;
    for (let n = 0; n <= (d + llavor) % 2; n++) {
      const inici = Date.now() - d * DIA - n * 3 * 60 * MINUT;
      const minuts = 15 + ((d * 7 + n * 13 + llavor * 5) % 60);
      plat.run(id, ETIQUETES[(d + n) % ETIQUETES.length]!, inici, inici + minuts * MINUT, (d + n) % 3 ? "natxos" : "crispetes", d % 4 ? null : 3 + (d % 3));
    }
  }
}

const anna = await compte("anna@prova.cat", "Anna Prova", true);
const bet = await compte("bet@prova.cat", "Bet Prova");
const carla = await compte("carla@prova.cat", "Carla Prova");
// amiga de l'anna i de la carla, per veure un perfil ple: @usuari llarg, nickname i un plat al microones
const dolors = await compte("dolors@prova.cat", "Dolors Prova");
const demo = await compte(DEMO_EMAIL, "Demo");
// la bet no en té, per provar el pop-up que li fa triar (per tornar-lo a veure: bun run prova --sense-usuari)
const posaUsuari = db.query<null, [string, string]>("UPDATE user SET username = ? WHERE id = ? AND username IS NULL");
// (ni el gènere, que també l'hi demana)
const posaGenere = db.query<null, [string, string]>("UPDATE user SET gender = ? WHERE id = ? AND gender IS NULL");
for (const c of [anna, carla, dolors]) posaGenere.run("f", c.id);
posaUsuari.run("anna", anna.id);
posaUsuari.run("carla", carla.id);
posaUsuari.run("dolors_escalfa_molt", dolors.id);
if (process.argv.includes("--sense-usuari")) db.query("UPDATE user SET username = NULL, gender = NULL WHERE id = ?").run(bet.id);
[anna, bet, demo, dolors].forEach((c, i) => { if (c.nou) plats(c.id, i); });
if (!db.query("SELECT 1 FROM timer WHERE userId = ? AND endedAt IS NULL").get(dolors.id))
  db.query("INSERT INTO timer (userId, label, startedAt, food) VALUES (?, 'projecte', ?, 'natxos')").run(dolors.id, Date.now() - 12 * MINUT);
// plats de temporada, de cada manera (els pot triar tothom encara que no en sigui: TEMPORADA_PROVA a package.json). L'anna i
// la carla tenen el raïm desbloquejat; el monster, només la carla: així es veu de les dues maneres
for (const [id, menjars] of [[anna.id, ["raim"]], [carla.id, ["raim", "monster"]]] as const) for (const menjar of menjars) {
  if (db.query("SELECT 1 FROM timer WHERE userId = ? AND food = ?").get(id, menjar)) continue;
  const inici = Date.now() - (menjar === "raim" ? 26 : 30) * 60 * MINUT;
  plat.run(id, "estudiar", inici, inici + 45 * MINUT, menjar, 5);
  db.query("INSERT INTO timer (userId, label, startedAt, endedAt, food, targetMs, overMs) VALUES (?, 'projecte', ?, ?, ?, ?, ?)")
    .run(id, inici + 60 * MINUT, inici + 92 * MINUT, menjar, 30 * MINUT, 30 * MINUT);
  const { id: sessio } = db.query<{ id: number }, [string, string]>("INSERT INTO sessio (userId, food, label, blocks, blockMs, breakMs) VALUES (?, ?, 'llegir', 2, 1500000, 300000) RETURNING id").get(id, menjar)!;
  for (const m of [120, 150]) db.query("INSERT INTO timer (userId, label, startedAt, endedAt, food, sessioId) VALUES (?, 'llegir', ?, ?, ?, ?)").run(id, inici + m * MINUT, inici + (m + 25) * MINUT, menjar, sessio);
  db.query("INSERT INTO descans (sessioId, startedAt, endedAt) VALUES (?, ?, ?)").run(sessio, inici + 145 * MINUT, inici + 150 * MINUT);
}
// un plat que l'anna va aturar i va continuar l'endemà: dues sessions
if (!db.query("SELECT 1 FROM sessio WHERE userId = ? AND blocks = 0").get(anna.id)) {
  const { id: sessio } = db.query<{ id: number }, [string]>("INSERT INTO sessio (userId, food, label, blocks, blockMs, breakMs) VALUES (?, 'natxos', 'projecte', 0, 0, 0) RETURNING id").get(anna.id)!;
  for (const [hores, minuts, previ] of [[25, 20, 0], [2, 35, 20]] as const) {
    const inici = Date.now() - hores * 60 * MINUT;
    db.query("INSERT INTO timer (userId, label, startedAt, endedAt, food, sessioId, previMs) VALUES (?, 'projecte', ?, ?, 'natxos', ?, ?)").run(anna.id, inici, inici + minuts * MINUT, sessio, previ * MINUT);
  }
}
// comentaris als darrers plats: llarg, de diverses línies, curt, amb markdown i cap
const COMENTARIS = ["He acabat el capítol de termodinàmica i he fet tots els exercicis del final, menys els dos darrers, que els deixo per demà al matí amb més calma.",
  "Primera línia curta\n\nI aquí continua el comentari.", "Molt bé!", "## **Resum** del [projecte](https://exemple.cat)\n- [x] disseny\n- [ ] proves"];
for (const { id } of [anna, bet]) {
  const darrers = db.query<{ id: number }, [string]>("SELECT id FROM timer WHERE userId = ? AND endedAt IS NOT NULL ORDER BY startedAt DESC LIMIT 4").all(id);
  darrers.forEach((p, i) => db.query("UPDATE timer SET comment = ? WHERE id = ? AND comment = ''").run(COMENTARIS[i]!, p.id));
}
for (const [x, y] of [[anna, bet], [anna, dolors], [carla, dolors]] as const) {
  const [a, b] = [x.id, y.id].sort() as [string, string];
  db.query("INSERT OR IGNORE INTO friendship (userA, userB, createdAt) VALUES (?, ?, ?)").run(a, b, Date.now());
}
db.query("INSERT OR IGNORE INTO friend_nickname (ownerId, targetId, nickname, updatedAt) VALUES (?, ?, 'Loles de la feina', ?)").run(anna.id, dolors.id, Date.now());

// la bet i la carla escalfen un plat, i la carla ha enviat dos dibuixets a l'anna (es posen de nou cada cop)
db.query("INSERT OR IGNORE INTO friendship (userA, userB, createdAt) VALUES (?, ?, ?)").run(...([anna.id, carla.id].sort() as [string, string]), Date.now());
for (const { id } of [bet, carla]) {
  if (!db.query("SELECT 1 FROM timer WHERE userId = ? AND endedAt IS NULL").get(id)) db.query("INSERT INTO timer (userId, label, startedAt, food) VALUES (?, 'estudiar', ?, 'natxos')").run(id, Date.now() - 12 * MINUT);
}
db.query("DELETE FROM drawing WHERE fromId IN (?1, ?2, ?3) AND toId IN (?1, ?2, ?3)").run(anna.id, bet.id, carla.id);
const dibuixet = db.query("INSERT INTO drawing (fromId, toId, icon, message, sentAt) VALUES (?, ?, ?, ?, ?)");
dibuixet.run(carla.id, anna.id, "gat-bracos", "", Date.now() - 120 * MINUT);
dibuixet.run(carla.id, anna.id, "cor-vermell", "Ànims amb l'examen! ".repeat(60).trim(), Date.now() - 61 * MINUT);
// i uns quants d'altres dies, ja tancats: per a l'historial de missatges
[["gat-actually", "actually! avui toca descansar ^^", 1], ["flama", "Vinga, que ja ho tens!", 3], ["cor-verd", "", 5], ["gat-bracos", "Molta sort demà!", 17]].forEach(([icona, text, dies], i) => {
  dibuixet.run([bet, carla][i % 2]!.id, anna.id, icona as string, text as string, Date.now() - (dies as number) * 1440 * MINUT);
});
db.query("UPDATE drawing SET seenAt = sentAt WHERE toId = ? AND sentAt < ?").run(anna.id, Date.now() - 720 * MINUT);

console.log(`Comptes: anna@prova.cat (@anna, admin) i bet@prova.cat (sense nom d'usuari), amigues, carla@prova.cat (@carla) i dolors@prova.cat (@dolors_escalfa_molt, escalfant un plat, amiga de l'anna i de la carla). Contrasenya: ${CONTRASENYA}`);
db.close();
