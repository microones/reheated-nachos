// El panell d'admin (/app/admin): la seva API. Només per a qui té isAdmin.
// Mai no hi surt cap etiqueta, comentari, valoració ni missatge. Tot el que s'hi canvia queda apuntat (registre.ts).
//   GET  /api/admin/panel              tot el que ensenya el panell, menys els usuaris
//   GET  /api/admin/llista/<nom>?...   el que hi ha darrere de cada xifra, per pàgines (llistes.ts)
//   GET  /api/admin/mail/<id>          un correu enviat, sencer (l'enllaç amb accés al compte no es desa mai: correu.ts)
//   GET  /api/admin/users              els usuaris; /users/<id>/sessions, les sessions obertes d'un
//   POST la resta: cadascuna diu què fa. Contesten { ok: true, ... } o { error }
import "./api";      // (en fa les taules)
import { actiu, avisPer, INTERRUPTORS, invitacionsPendents, limit, LIMITS, novaInvitacio, posaAvis, posaInterruptor, posaLimit, posaRegistre, registre, treuAvis } from "./ajustos";
import { auth, BASE, createUserWithTempPassword, db, DELETED_EMAIL_DOMAIN, DEMO_EMAIL, PORT, resetPassword, validEmail } from "./auth";
import { comprova, copies, fesCopia, fitxerCopia, mida } from "./copies";
import { banIpByHand, clearMailConfig, dayStart, daysAgo, latestMail, logoFile, mailConfig, mailDetail, modelMessage, overview, render, sendTest, setMailConfig, unbanIp } from "./correu";
import { canvia, canviaTothom, quiHiHa, tancaCanals, tancaTots } from "./directe";
import { dispositiu, llista, quiEs } from "./llistes";
import { desaPlat, desaTemporada, esborraTemporada, FOODS, NOMS, plats, posaTemporada, temporades } from "./menjars";
import { advanceEveryone } from "./pomodoro";
import { apunta, errors, mitjana, netejaErrors, quantsErrors } from "./registre";
import { avisaAmics } from "./social";
import { versioWeb } from "./web";

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });
type Cos = Record<string, unknown>;
async function llegeixCos(req: Request): Promise<Cos> {
  try { const b = await req.json(); return b && typeof b === "object" && !Array.isArray(b) ? b as Cos : {}; } catch { return {}; }
}
const DIA = 86_400_000, ENGEGAT = Date.now();

type Usuari = { id: string; email: string; name: string; emailVerified: number; isAdmin: number; suspes: number };
const q = {
  // per usuari: plats acabats (una sessió és un de sol) i el seu temps, si n'escalfa un ara (en pausa no compta), amics i entrades
  usuaris: db.query<Record<string, unknown>, [number]>(`
    SELECT u.id, u.email, u.name, u.username, u.gender, u.createdAt, u.isAdmin, u.mustChangePassword, u.emailVerified, u.suspes,
           COUNT(DISTINCT COALESCE('s' || t.sessioId, t.id)) AS plats,
           COALESCE(SUM(t.endedAt - t.startedAt), 0) AS totalMs,
           COALESCE(SUM(CASE WHEN t.startedAt >= ?1 THEN t.endedAt - t.startedAt END), 0) AS weekMs,
           MAX(t.startedAt) AS lastAt,
           (SELECT COUNT(*) FROM timer r WHERE r.userId = u.id AND r.endedAt IS NULL AND r.pausedAt IS NULL) AS running,
           (SELECT COUNT(*) FROM friendship f WHERE f.userA = u.id OR f.userB = u.id) AS amics,
           (SELECT MAX(s.updatedAt) FROM session s WHERE s.userId = u.id) AS lastSeen,
           (SELECT MAX(a.day) FROM activity a WHERE a.userId = u.id) AS lastDay,
           (SELECT a.updatedAt FROM avatar a WHERE a.userId = u.id) AS avatar
    FROM user u LEFT JOIN timer t ON t.userId = u.id AND t.endedAt IS NOT NULL
    GROUP BY u.id ORDER BY u.createdAt`),
  usuari: db.query<Usuari, [string]>("SELECT id, email, name, emailVerified, isAdmin, suspes FROM user WHERE id = ?"),
  correuAgafat: db.query<{ id: string }, [string, string]>("SELECT id FROM user WHERE lower(email) = ? AND id <> ?"),
  sessions: db.query<{ id: string; userAgent: string | null; createdAt: string; updatedAt: string; expiresAt: string }, [string]>("SELECT id, userAgent, createdAt, updatedAt, expiresAt FROM session WHERE userId = ? ORDER BY updatedAt DESC"),
  tancaSessio: db.query<{ id: string }, [string, string]>("DELETE FROM session WHERE id = ? AND userId = ? RETURNING id"),
  tancaSessions: db.query<null, [string]>("DELETE FROM session WHERE userId = ?"),
  pausa: db.query<null, [number, string]>("UPDATE timer SET pausedAt = ? WHERE userId = ? AND endedAt IS NULL AND pausedAt IS NULL"),
  suspen: db.query<null, [number, string]>("UPDATE user SET suspes = ? WHERE id = ?"),
  admin: db.query<null, [number, string]>("UPDATE user SET isAdmin = ? WHERE id = ?"),
  perPlat: db.query<{ food: string; n: number }, []>("SELECT food, COUNT(DISTINCT COALESCE('s' || sessioId, id)) AS n FROM timer WHERE endedAt IS NOT NULL GROUP BY food"),
  desbloquejats: db.query<{ food: string; n: number }, []>("SELECT food, COUNT(*) AS n FROM unlocked_food GROUP BY food"),
  claus: db.query<{ id: number; userId: string; name: string; de: string; gender: string | null; canWrite: number; lastUsedAt: number | null; avui: number; mes: number }, [string, string]>(`
    SELECT k.id, k.userId, k.name, u.name AS de, u.gender, k.canWrite, k.lastUsedAt,
      COALESCE((SELECT n FROM api_us WHERE keyId = k.id AND day = ?1), 0) AS avui, COALESCE((SELECT SUM(n) FROM api_us WHERE keyId = k.id AND day > ?2), 0) AS mes
    FROM api_key k JOIN user u ON u.id = k.userId ORDER BY avui DESC, mes DESC, k.id`),
  treuClau: db.query<{ userId: string }, [number]>("DELETE FROM api_key WHERE id = ? RETURNING userId"),
  android: db.query<{ n: number }, []>("SELECT COUNT(DISTINCT userId) AS n FROM session WHERE userAgent LIKE '%ReheatedNachosAndroid/%'"),
  demo: db.query<{ id: string }, [string]>("SELECT id FROM user WHERE email = ?"),
};
const dia = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function panell(ara = Date.now()) {
  const n = new Map(q.perPlat.all().map((p) => [p.food, p.n])), tenen = new Map(q.desbloquejats.all().map((p) => [p.food, p.n])), info = plats();
  return {
    ...overview(ara),
    ...quiHiHa(),
    correu: { ...mailConfig(), ultims: latestMail() },
    temporades: temporades(),
    plats: FOODS.map((food) => ({ food, nom: NOMS[food], ...info[food], n: n.get(food) ?? 0, tenen: tenen.get(food) ?? 0 })),
    claus: q.claus.all(dia(ara), dia(ara - 30 * DIA)).map((k) => ({ ...k, canWrite: !!k.canWrite })),
    limits: Object.entries(LIMITS).map(([clau, l]) => ({ clau, nom: l.nom, max: l.max, def: l.def, valor: limit(clau as keyof typeof LIMITS) })),
    interruptors: Object.entries(INTERRUPTORS).map(([clau, i]) => ({ clau, nom: i.nom, si: actiu(clau as keyof typeof INTERRUPTORS) })),
    registre: registre(), invitacions: invitacionsPendents(ara),
    avis: avisPer(true, ara),
    servidor: { versio: versioWeb(), bun: Bun.version, engegat: ENGEGAT, memoria: process.memoryUsage.rss(), mitjana: mitjana(), android: q.android.get()!.n, mida: mida(), copies: copies() },
    errors: errors(), nErrors: quantsErrors(0), errors24h: quantsErrors(ara - DIA),
  };
}

// baixar una còpia és endur-se totes les dades: es torna a demanar la contrasenya (i no es pot anar provant)
const fallades = new Map<string, { n: number; fins: number }>();
async function contrasenyaBona(userId: string, password: unknown): Promise<string | null> {
  const f = fallades.get(userId), ara = Date.now();
  if (f && f.fins > ara && f.n >= 5) return "Massa intents. Torna-ho a provar d'aquí a un quart d'hora.";
  const ctx = await auth.$context;
  const hash = (await ctx.internalAdapter.findAccounts(userId)).find((a) => a.providerId === "credential")?.password;
  if (hash && typeof password === "string" && password && await ctx.password.verify({ hash, password })) { fallades.delete(userId); return null; }
  fallades.set(userId, { n: (f && f.fins > ara ? f.n : 0) + 1, fins: ara + 900_000 });
  return "La contrasenya no és correcta.";
}

export async function adminApi(req: Request, path: string, eines: { deleteAccount: (id: string) => void }): Promise<Response> {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return json({ error: "No has iniciat sessió" }, 401);
  const me = session.user as typeof session.user & { isAdmin?: boolean; mustChangePassword?: boolean };
  if (!me.isAdmin) return json({ error: "No tens permís" }, 403);
  if (me.mustChangePassword) return json({ error: "Abans has de canviar la contrasenya" }, 403);
  const ruta = path.slice("/api/admin".length);
  const appUrl = (process.env.BETTER_AUTH_URL ?? `http://localhost:${PORT}`) + BASE + "/";

  if (req.method === "GET") {
    if (ruta === "/panel") return json(panell());
    if (ruta === "/users") { advanceEveryone(); return json(q.usuaris.all(dayStart(daysAgo(6))).map((u) => ({ ...u, jo: u.id === me.id, demo: u.email === DEMO_EMAIL, eliminat: String(u.email).endsWith("@" + DELETED_EMAIL_DOMAIN) }))); }
    const s = /^\/users\/([\w-]+)\/sessions$/.exec(ruta);
    if (s) return json(q.sessions.all(s[1]!).filter((x) => new Date(x.expiresAt).getTime() > Date.now())
      .map((x) => ({ id: x.id, on: dispositiu(x.userAgent), des: new Date(x.createdAt).getTime(), vista: new Date(x.updatedAt).getTime(), aquesta: x.id === session.session.id })));
    const ll = /^\/llista\/([a-z]+)$/.exec(ruta);
    if (ll) { const r = llista(ll[1]!, new URL(req.url).searchParams); return typeof r === "string" ? json({ error: r }, 400) : json(r); }
    const c = /^\/mail\/(\d{1,15})$/.exec(ruta);
    if (c) {
      const m = mailDetail(Number(c[1]));
      if (!m) return json({ error: "Aquest correu no hi és" }, 404);
      const { uid, ...dades } = m;
      return json({ ...dades, qui: quiEs(uid) });
    }
    // el model del correu, com a pàgina (amb el logo de la ruta següent en comptes de l'adjunt)
    if (ruta === "/mail/preview") {
      const html = render(modelMessage(me.name, appUrl)).html.replace("cid:logo", `${BASE}/api/admin/mail/logo`);
      return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    }
    if (ruta === "/mail/logo") return new Response(logoFile(), { headers: { "content-type": "image/png" } });
    return json({ error: "No trobat" }, 404);
  }
  if (req.method !== "POST") return json({ error: "No trobat" }, 404);

  const cos = await llegeixCos(req), text = (k: string) => (typeof cos[k] === "string" ? cos[k] as string : "");
  // no: el que ha fallat (o null); fet: el que s'apunta al registre
  const acaba = (no: string | null, fet: string, status = 400) => { if (no) return json({ error: no }, status); apunta(me.id, fet); return json({ ok: true }); };
  const prova = async (f: () => unknown, fet: string) => { try { await f(); return acaba(null, fet); } catch (e) { return json({ error: (e as Error).message }, 400); } };

  switch (ruta) {
    case "/ban": return prova(() => banIpByHand(text("ip"), Number(cos.hours)), "ha bloquejat la IP " + text("ip").trim());
    case "/unban":
      if (!text("ip") || text("ip").length > 100) return json({ error: "Falta la IP" }, 400);
      unbanIp(text("ip"));
      return acaba(null, "ha desbloquejat la IP " + text("ip"));
    // qui envia els correus (la contrasenya no es torna a dir mai)
    case "/mail": return prova(() => setMailConfig(text("user"), text("pass")), "ha canviat el remitent dels correus");
    case "/mail/remove": clearMailConfig(); return acaba(null, "ha tret el remitent dels correus");
    case "/mail/test": try { await sendTest(me.email, me.name, appUrl); return json({ ok: true, to: me.email }); } catch (e) { return json({ error: (e as Error).message }, 400); }
    case "/dishes": {
      const no = desaPlat(cos.food, cos);
      if (!no) canviaTothom("plats");
      return acaba(no, "ha canviat el plat " + (NOMS[text("food")] ?? ""));
    }
    case "/limits": return acaba(posaLimit(cos.clau, cos.valor), `ha canviat un límit: ${LIMITS[text("clau") as keyof typeof LIMITS]?.nom}, ${cos.valor}`);
    case "/switches": {
      const no = posaInterruptor(cos.clau, cos.si);
      if (!no && cos.clau === "manteniment" && cos.si) tancaTots();
      if (!no && cos.clau === "demo" && !cos.si) { const d = q.demo.get(DEMO_EMAIL); if (d) { q.tancaSessions.run(d.id); tancaCanals(d.id); } }
      if (!no && cos.clau === "dibuixets") canviaTothom("amics");
      return acaba(no, `ha ${cos.si ? "activat" : "desactivat"}: ${INTERRUPTORS[text("clau") as keyof typeof INTERRUPTORS]?.nom}`);
    }
    case "/signup": return acaba(posaRegistre(cos.valor), "ha canviat qui es pot registrar: " + ({ obert: "tothom", invitacio: "només amb invitació", tancat: "ningú" }[text("valor")] ?? ""));
    case "/invite": { const codi = novaInvitacio(); apunta(me.id, "ha creat una invitació"); return json({ ok: true, url: appUrl + "registre?invitacio=" + codi }); }
    case "/notice": { const no = posaAvis(cos); if (!no) canviaTothom("plats"); return acaba(no, "ha publicat un avís"); }
    case "/notice/remove": treuAvis(); canviaTothom("plats"); return acaba(null, "ha tret l'avís");
    case "/backup": return prova(() => fesCopia(), "ha fet una còpia de la base de dades");
    case "/backup/download": {
      const f = fitxerCopia(cos.nom);
      if (!f) return json({ error: "Aquesta còpia ja no hi és" }, 404);
      const no = await contrasenyaBona(me.id, cos.password);
      if (no) return json({ error: no }, 403);
      apunta(me.id, "ha baixat una còpia de la base de dades");
      return new Response(f, { headers: { "content-type": "application/vnd.sqlite3", "content-disposition": `attachment; filename="${cos.nom}"`, "cache-control": "no-store" } });
    }
    case "/check": return json({ ok: true, mal: comprova() });
    case "/errors/clear": netejaErrors(); return acaba(null, "ha buidat els errors");
    case "/users": {
      if (!text("email")) return json({ error: "Falta el correu" }, 400);
      try {
        const { user, password } = await createUserWithTempPassword(text("email"), text("name"));
        apunta(me.id, "ha creat el compte de {u}", user.id);
        return json({ email: user.email, password }, 201);
      } catch (e) { return json({ error: (e as Error).message }, 400); }
    }
  }

  // les temporades dels plats (menjars.ts): { nom, dies: [{ des: "mm-dd", fins: "mm-dd" }] }; de quina és cada plat: { food }
  const t = /^\/seasons(?:\/(\d{1,15}))?(\/delete|\/food)?$/.exec(ruta);
  if (t) {
    const id = t[1] === undefined ? null : Number(t[1]), nom = temporades().find((x) => x.id === id)?.nom ?? text("nom");
    const no = t[2] === undefined ? desaTemporada(id, cos) : id === null ? "Falta la temporada" : t[2] === "/delete" ? esborraTemporada(id) : posaTemporada(cos.food, id);
    if (!no) canviaTothom("plats");
    return acaba(no, (t[2] === "/delete" ? "ha esborrat" : id === null ? "ha creat" : "ha canviat") + " la temporada " + nom);
  }
  const k = /^\/keys\/(\d{1,15})\/delete$/.exec(ruta);
  if (k) {
    const de = q.treuClau.get(Number(k[1]));
    if (!de) return json({ error: "No s'ha trobat la clau" }, 404);
    apunta(me.id, "ha esborrat una clau de l'API de {u}", de.userId);
    return json({ ok: true });
  }

  const m = /^\/users\/([\w-]+)\/(edit|reset|delete|confirm|resend|suspend|admin|sessions)$/.exec(ruta);
  if (!m) return json({ error: "No trobat" }, 404);
  const [id, que] = [m[1]!, m[2]!], u = q.usuari.get(id);
  if (!u) return json({ error: "Aquest usuari no existeix" }, 404);
  const eliminat = u.email.endsWith("@" + DELETED_EMAIL_DOMAIN), si = cos.si === true, ctx = await auth.$context;
  if (u.email === DEMO_EMAIL) return json({ error: "El compte demo està protegit" }, 403);
  if (eliminat && que !== "delete") return json({ error: "Aquest compte està eliminat" }, 400);
  if (id === me.id && !["edit", "sessions"].includes(que)) return json({ error: "No ho pots fer amb el teu propi compte" }, 400);
  const fet = (que: string) => { apunta(me.id, que, id); return json({ ok: true }); };
  switch (que) {
    case "edit": {
      const name = text("name").trim().slice(0, 100), email = text("email").trim().toLowerCase();
      if (!name) return json({ error: "El nom no pot quedar buit" }, 400);
      if (!validEmail(email)) return json({ error: "El correu no és vàlid" }, 400);
      if (email === DEMO_EMAIL || email.endsWith("@" + DELETED_EMAIL_DOMAIN)) return json({ error: "Aquest correu no es pot fer servir" }, 400);
      if (q.correuAgafat.get(email, id)) return json({ error: "Aquest correu ja és d'un altre usuari" }, 409);
      // (les sol·licituds d'amistat enviades a l'adreça d'abans la segueixen: un trigger, a correu.ts)
      await ctx.internalAdapter.updateUser(id, { name, email });
      avisaAmics(id);
      return fet("ha editat el compte de {u}");
    }
    case "reset": { const password = await resetPassword(id); tancaCanals(id); apunta(me.id, "ha posat una contrasenya nova a {u}", id); return json({ ok: true, email: u.email, password }); }
    case "delete": eines.deleteAccount(id); apunta(me.id, "ha eliminat un compte"); return json({ ok: true });
    case "confirm": await ctx.internalAdapter.updateUser(id, { emailVerified: true }); return fet("ha confirmat el correu de {u}");
    case "resend":
      if (u.emailVerified) return json({ error: "Ja té el correu confirmat" }, 400);
      await auth.api.sendVerificationEmail({ body: { email: u.email, callbackURL: BASE + "/" } });
      return fet("ha tornat a enviar la confirmació a {u}");
    case "suspend":
      if (si && u.isAdmin) return json({ error: "Abans treu-li el permís d'admin" }, 400);
      q.suspen.run(+si, id);
      // (el que escalfa es queda en pausa: si no, comptaria fins que pogués tornar a entrar)
      if (si) { q.pausa.run(Date.now(), id); q.tancaSessions.run(id); tancaCanals(id); avisaAmics(id); }
      return fet(si ? "ha suspès el compte de {u}" : "ha tret la suspensió a {u}");
    case "admin":
      if (si && (!u.emailVerified || u.suspes)) return json({ error: "Ha de tenir el correu confirmat i no estar en suspensió" }, 400);
      q.admin.run(+si, id);
      canvia(id, "compte");
      return fet(si ? "ha donat el permís d'admin a {u}" : "ha tret el permís d'admin a {u}");
    default:   // sessions: tanca'n una
      if (text("id") === session.session.id) return json({ error: "És la sessió que fas servir ara" }, 400);
      if (!q.tancaSessio.get(text("id"), id)) return json({ error: "Aquesta sessió ja no hi és" }, 404);
      tancaCanals(id);   // (les altres pàgines es tornen a connectar soles)
      return fet("ha tancat una sessió de {u}");
  }
}
