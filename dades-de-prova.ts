// Omple la base de dades de prova (prova.db), la que fa servir "bun run dev". Ús:  bun run prova
// Es pot tornar a executar: només hi afegeix el que falta. No s'executa mai sobre cap altra base de dades.
if (!/(^|\/)prova\.db$/.test(process.env.DB_PATH ?? "")) {
  console.error("Només per a la base de dades de prova: bun run prova");
  process.exit(1);
}
const { auth, createUserWithTempPassword, db, DEMO_EMAIL } = await import("./auth");
await import("./social");   // crea les taules d'amics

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
const demo = await compte(DEMO_EMAIL, "Demo");
// la bet no en té, per provar el pop-up que li fa triar (per tornar-lo a veure: bun run prova --sense-usuari)
const posaUsuari = db.query<null, [string, string]>("UPDATE user SET username = ? WHERE id = ? AND username IS NULL");
posaUsuari.run("anna", anna.id);
posaUsuari.run("carla", carla.id);
if (process.argv.includes("--sense-usuari")) db.query("UPDATE user SET username = NULL WHERE id = ?").run(bet.id);
[anna, bet, demo].forEach((c, i) => { if (c.nou) plats(c.id, i); });
const [a, b] = [anna.id, bet.id].sort() as [string, string];
db.query("INSERT OR IGNORE INTO friendship (userA, userB, createdAt) VALUES (?, ?, ?)").run(a, b, Date.now());

console.log(`Comptes: anna@prova.cat (@anna, admin) i bet@prova.cat (sense nom d'usuari), amigues, i carla@prova.cat (@carla). Contrasenya: ${CONTRASENYA}`);
db.close();
