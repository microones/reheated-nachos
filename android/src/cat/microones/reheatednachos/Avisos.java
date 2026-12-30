package cat.microones.reheatednachos;

import android.app.*;
import android.content.*;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.util.Log;
import org.json.*;

/**
 * La notificació del plat en marxa. Aquí no se sap res de plats ni de pomodoros: la pàgina envia un "guió"
 * (public/fora-linia.js), que és una llista de fases amb l'hora en què comença cadascuna, i això el segueix:
 * mostra la fase que toca, posa una alarma per a la següent i, si la fase porta so, sona. El rellotge el fa
 * córrer Android, encara que l'app estigui tancada.
 */
class Avisos {
	private static final int ID = 1, ID_ATURAT = 2;
	private static final long TARD = 5 * 60_000;   // si fa més que això que havia de sonar (mòbil apagat), ja no sona

	private static SharedPreferences desat(Context c) { return c.getSharedPreferences("avisos", Context.MODE_PRIVATE); }
	private static NotificationManager gestor(Context c) { return c.getSystemService(NotificationManager.class); }

	/** Un guió nou. Si el d'abans tenia alguna fase que ja havia de sonar i encara no ho ha fet, primer sona. */
	static synchronized void guio(Context c, JSONObject nou) throws JSONException {
		JSONArray fases = nou.getJSONArray("fases");
		if (fases.length() > 60) throw new JSONException("massa fases");
		for (int i = 0; i < fases.length(); i++) comprova(fases.getJSONObject(i));
		mostra(c);
		desat(c).edit().putString("guio", new JSONObject().put("fases", fases).put("so", nou.optBoolean("so", true)).put("color", nou.optString("color")).put("dibuix", nou.optString("dibuix")).toString()).commit();
		mostra(c);
	}
	private static void comprova(JSONObject f) throws JSONException {
		f.getLong("des");
		if (f.getString("clau").length() > 300 || f.getString("titol").length() > 300 || f.optString("text").length() > 300) throw new JSONException("text massa llarg");
		JSONArray b = f.getJSONArray("botons");
		JSONObject barra = f.optJSONObject("barra");
		if (barra != null && barra.getJSONArray("trossos").length() > 40) throw new JSONException("barra incorrecta");
		if (b.length() > 3) throw new JSONException("massa botons");
		for (int i = 0; i < b.length(); i++) if (b.getJSONObject(i).getString("id").length() > 200 || b.getJSONObject(i).getString("text").length() > 50) throw new JSONException("botó massa llarg");
	}

	/** La notificació ha de tornar a sortir encara que sigui la mateixa (mòbil reiniciat). */
	static synchronized void refa(Context c) {
		desat(c).edit().remove("posada").commit();
		mostra(c);
	}

	/** Mostra la fase que toca ara i programa la següent. */
	static synchronized void mostra(Context c) {
		try {
			SharedPreferences s = desat(c);
			JSONObject g = new JSONObject(s.getString("guio", "{\"fases\":[]}"));
			JSONArray fases = g.getJSONArray("fases");
			long ara = System.currentTimeMillis();
			JSONObject f = null, seguent = null;
			for (int i = 0; i < fases.length(); i++) {
				JSONObject x = fases.getJSONObject(i);
				if (x.getLong("des") <= ara) f = x; else { seguent = x; break; }
			}
			// (la primera comença ara mateix: el rellotge de la pàgina i aquest són el mateix, però per si de cas)
			if (f == null && seguent != null && seguent == fases.getJSONObject(0)) { f = seguent; seguent = fases.length() > 1 ? fases.getJSONObject(1) : null; }
			long fins = f == null ? 0 : f.optLong("fins");
			if (fins > 0 && fins <= ara) f = null;
			programa(c, seguent != null ? seguent.getLong("des") : f != null ? fins : 0, seguent != null && !seguent.isNull("so"));
			if (f == null) { barra(c, null); gestor(c).cancel(ID); s.edit().remove("posada").remove("clau").commit(); return; }

			// la barra no corre sola: es torna a pintar cada minut, però només amb el mòbil despert (RTC, sense WAKEUP)
			barra(c, f);
			String clau = f.getString("clau"), abans = s.getString("clau", "");
			boolean nova = !clau.equals(abans);
			// si qui la mirava l'ha tret, no torna fins que el plat canvia d'estat
			if (clau.equals(s.getString("treta", ""))) return;
			// el que es veu és igual: no es toca (tornar-la a posar tallaria el so que encara sona)
			String posada = clau + f.optString("titol") + f.optString("text") + f.optString("rellotge") + f.optLong("base") + f.getJSONArray("botons") + g.optString("color") + g.optString("dibuix").hashCode() + (f.has("barra") ? fet(f) / 60_000 : "");
			if (posada.equals(s.getString("posada", ""))) return;
			boolean sona = nova && !f.isNull("so") && ara - f.getLong("des") < TARD && g.optBoolean("so", true) && !Principal.esVeu;
			boolean calla = nova && !f.isNull("so") && !sona;
			gestor(c).notify(ID, construeix(c, f, g.optString("color"), g.optString("dibuix"), sona ? "so-" + f.getString("so") : "marxa"));
			s.edit().putString("posada", posada).putString("clau", clau).putString("ultim", f.optString("que", f.getString("titol"))).remove("treta").commit();
			if (BuildConfig.PROVES) Log.i("NACHOS", "fase " + clau + (sona ? " SONA " + f.getString("so") : calla ? " (callada)" : "") + " retard=" + (ara - f.getLong("des")) + "ms");
		} catch (JSONException e) { Log.e("NACHOS", "guió", e); gestor(c).cancel(ID); }
	}

	/** El plat s'ha aturat: una notificació nova que fa el ding i es treu sola (el canal respecta el no molestar del mòbil). */
	private static void aviatAturat(Context c, String que, String color) {
		canals(c);
		Notification.Builder n = new Notification.Builder(c, "so-ding")
			.setSmallIcon(R.drawable.insignia).setContentTitle("plat aturat").setContentText(que)
			.setAutoCancel(true).setTimeoutAfter(15_000).setCategory(Notification.CATEGORY_STATUS)
			.setVisibility(Notification.VISIBILITY_PRIVATE)
			.setContentIntent(PendingIntent.getActivity(c, 0, new Intent(c, Principal.class), PendingIntent.FLAG_IMMUTABLE));
		try { n.setColor(Color.parseColor(color)); } catch (IllegalArgumentException e) { /* sense color */ }
		gestor(c).notify(ID_ATURAT, n.build());
	}

	private static Notification construeix(Context c, JSONObject f, String color, String dibuix, String canal) throws JSONException {
		canals(c);
		boolean fixa = f.optBoolean("fixa", true);
		String clau = f.getString("clau"), rellotge = f.isNull("rellotge") ? "" : f.optString("rellotge");
		Notification.Builder n = new Notification.Builder(c, canal)
			.setSmallIcon(R.drawable.insignia).setContentTitle(f.getString("titol")).setContentText(f.optString("text"))
			.setOngoing(fixa).setAutoCancel(!fixa).setOnlyAlertOnce(canal.equals("marxa"))
			.setCategory(fixa ? Notification.CATEGORY_STOPWATCH : Notification.CATEGORY_ALARM)
			.setVisibility(Notification.VISIBILITY_PRIVATE)
			.setContentIntent(PendingIntent.getActivity(c, 0, new Intent(c, Principal.class), PendingIntent.FLAG_IMMUTABLE))
			.setDeleteIntent(Receptor.intent(c, "treta", clau, null));
		int tema = Notification.COLOR_DEFAULT;
		try { tema = Color.parseColor(color); n.setColor(tema); } catch (IllegalArgumentException e) { /* sense color */ }
		posaBarra(n, f, tema);
		// el dibuix del plat, transparent: es veu sobre el fons que posi cada mòbil, clar o fosc
		try {
			byte[] png = android.util.Base64.decode(dibuix, android.util.Base64.DEFAULT);
			android.graphics.Bitmap b = png.length == 0 ? null : android.graphics.BitmapFactory.decodeByteArray(png, 0, png.length);
			if (b != null) n.setLargeIcon(b);
		} catch (IllegalArgumentException e) { /* sense dibuix */ }
		if (rellotge.isEmpty()) n.setShowWhen(false);
		else n.setShowWhen(true).setWhen(f.getLong("base")).setUsesChronometer(true).setChronometerCountDown(rellotge.equals("avall"));
		if (f.optLong("fins") > 0) n.setTimeoutAfter(Math.max(1, f.getLong("fins") - System.currentTimeMillis()));
		JSONArray botons = f.getJSONArray("botons");
		for (int i = 0; i < botons.length(); i++) {
			JSONObject b = botons.getJSONObject(i);
			n.addAction(new Notification.Action.Builder(null, b.getString("text"), Receptor.intent(c, "boto", b.getString("id"), b.toString())).build());
		}
		// notificació en directe (Android 16): a dalt de tot, a la pantalla de bloqueig i a la barra d'estat
		if (f.optBoolean("viva")) n.getExtras().putBoolean("android.requestPromotedOngoing", true);
		return n.build();
	}

	/** Quant hi ha fet de la barra ara mateix. */
	private static long fet(JSONObject f) {
		JSONObject b = f.optJSONObject("barra");
		if (b == null) return 0;
		return Math.max(0, b.optLong("fet")) + (b.optBoolean("corre") ? Math.max(0, System.currentTimeMillis() - f.optLong("des")) : 0);
	}
	private static void posaBarra(Notification.Builder n, JSONObject f, int color) throws JSONException {
		JSONObject b = f.optJSONObject("barra");
		if (b == null) return;
		JSONArray trossos = b.getJSONArray("trossos");
		int total = 0;
		for (int i = 0; i < trossos.length(); i++) total += (int) (trossos.getLong(i) / 1000);
		int fet = (int) Math.min(total, fet(f) / 1000);
		if (total <= 0) return;
		// un tros per bloc i per descans (Android 16); abans, una barra sencera
		if (Build.VERSION.SDK_INT < 36) { n.setProgress(total, fet, false); return; }
		Notification.ProgressStyle s = new Notification.ProgressStyle().setStyledByProgress(true).setProgress(fet);
		for (int i = 0; i < trossos.length(); i++) s.addProgressSegment(new Notification.ProgressStyle.Segment(Math.max(1, (int) (trossos.getLong(i) / 1000))).setColor(color));
		n.setStyle(s);
	}
	private static void barra(Context c, JSONObject f) {
		AlarmManager a = c.getSystemService(AlarmManager.class);
		PendingIntent p = Receptor.intent(c, "fase", "barra", null);
		a.cancel(p);
		JSONObject b = f == null ? null : f.optJSONObject("barra");
		if (b != null && b.optBoolean("corre")) a.set(AlarmManager.RTC, System.currentTimeMillis() + 60_000, p);
	}

	// "marxa" no fa soroll; els altres sonen, un canal per so (Android no deixa canviar el so d'un canal)
	private static void canals(Context c) {
		NotificationChannel m = new NotificationChannel("marxa", "el plat en marxa", NotificationManager.IMPORTANCE_DEFAULT);
		m.setSound(null, null);
		gestor(c).createNotificationChannel(m);
		canal(c, "so-acabat", "temps acabat", R.raw.acabat);
		canal(c, "so-ding", "plat aturat o descans acabat", R.raw.ding);
	}
	private static void canal(Context c, String id, String nom, int so) {
		NotificationChannel k = new NotificationChannel(id, nom, NotificationManager.IMPORTANCE_HIGH);
		k.setSound(Uri.parse("android.resource://" + c.getPackageName() + "/" + so),
			new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
		k.enableVibration(true);
		gestor(c).createNotificationChannel(k);
	}

	/** Si l'usuari deixa posar alarmes a l'hora justa (a partir d'Android 14, per defecte no). */
	static boolean potSerExacta(Context c) { return Build.VERSION.SDK_INT < 31 || c.getSystemService(AlarmManager.class).canScheduleExactAlarms(); }

	private static void programa(Context c, long quan, boolean sona) {
		AlarmManager a = c.getSystemService(AlarmManager.class);
		PendingIntent p = Receptor.intent(c, "fase", "", null);
		a.cancel(p);
		if (quan <= 0) return;
		boolean exactes = potSerExacta(c);
		// setAlarmClock: l'única que el sistema no endarrereix mai, ni amb la pantalla apagada fa estona
		if (sona && exactes) a.setAlarmClock(new AlarmManager.AlarmClockInfo(quan, PendingIntent.getActivity(c, 0, new Intent(c, Principal.class), PendingIntent.FLAG_IMMUTABLE)), p);
		else a.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, quan, p);
	}

	static synchronized void treta(Context c, String clau) { desat(c).edit().putString("treta", clau).remove("posada").commit(); }

	/** El que es veu de seguida en prémer un botó, mentre la pàgina no contesta. */
	static synchronized void efecte(Context c, JSONObject boto) throws JSONException {
		String efecte = boto.optString("efecte");
		if (efecte.equals("res") && !boto.optBoolean("repren")) return;
		JSONObject g = new JSONObject(desat(c).getString("guio", "{\"fases\":[]}"));
		JSONArray fases = g.getJSONArray("fases"), noves = new JSONArray();
		long ara = System.currentTimeMillis();
		if (efecte.equals("congela") && fases.length() > 0) {
			JSONObject f = fases.getJSONObject(0), congelat = boto.getJSONObject("congelat");
			for (int i = 1; i < fases.length() && fases.getJSONObject(i).getLong("des") <= ara; i++) f = fases.getJSONObject(i);
			long t = Math.max(0, f.optString("rellotge").equals("avall") ? f.getLong("base") - ara : ara - f.getLong("base")) / 1000;
			String temps = t >= 3600 ? String.format("%d:%02d:%02d", t / 3600, t / 60 % 60, t % 60) : String.format("%d:%02d", t / 60, t % 60);
			String text = f.optString("text");
			JSONObject barra = f.optJSONObject("barra");
			String rel = f.optString("rellotge");
			// com era abans de pausar, i quant marcava el rellotge, per poder continuar de seguida
			if ((rel.equals("amunt") || rel.equals("avall")) && f.has("botons")) {
				long marcava = Math.max(0, rel.equals("avall") ? f.getLong("base") - ara : ara - f.getLong("base"));
				f.put("abans", new JSONObject().put("titol", f.getString("titol")).put("text", f.optString("text")).put("botons", f.getJSONArray("botons")).put("rellotge", rel).put("ms", marcava).put("clau", f.getString("clau")));
			}
			if (barra != null) barra.put("fet", fet(f)).put("corre", false);
			f.put("des", ara).put("clau", f.getString("clau") + "congelat").put("titol", congelat.getString("titol")).put("botons", congelat.getJSONArray("botons"))
				.put("rellotge", JSONObject.NULL).put("text", congelat.has("text") ? congelat.getString("text").replace("{t}", temps) : (text.isEmpty() ? "" : text + " | ") + temps).put("viva", false).put("so", JSONObject.NULL).remove("fins");
			noves.put(f);
		}
		// continuar (només si la web ho demana amb `repren`; una app vella no ho sap i la web antiga no ho envia): la fase d'abans
		// de pausar, amb el rellotge tornant a córrer des d'ara, sense esperar la pàgina
		if (efecte.equals("res") && boto.optBoolean("repren") && fases.length() > 0) {
			JSONObject f = fases.getJSONObject(0);
			for (int i = 1; i < fases.length() && fases.getJSONObject(i).getLong("des") <= ara; i++) f = fases.getJSONObject(i);
			JSONObject abans = f.optJSONObject("abans");
			if (abans == null) return;
			boolean avall = abans.getString("rellotge").equals("avall");
			long ms = abans.getLong("ms");
			JSONObject barra = f.optJSONObject("barra");
			if (barra != null) barra.put("corre", true);
			f.put("des", ara).put("clau", abans.optString("clau", f.getString("clau")) + "~" + ara).put("titol", abans.getString("titol")).put("text", abans.optString("text"))
				.put("botons", abans.getJSONArray("botons")).put("rellotge", avall ? "avall" : "amunt").put("base", avall ? ara + ms : ara - ms).put("viva", true).put("so", JSONObject.NULL).remove("abans");
			noves.put(f);
		}
		SharedPreferences s = desat(c);
		boolean hiHavia = !s.getString("clau", "").isEmpty();
		s.edit().putString("guio", g.put("fases", noves).toString()).commit();
		mostra(c);
		// aturat des d'aquest mòbil, amb el botó: ding, com a la web. Si s'atura des d'un altre dispositiu, no sona (ho ha fet a propòsit);
		// amb l'app oberta, ja sona la pàgina
		if (efecte.equals("treu") && hiHavia && g.optBoolean("so", true) && !Principal.esVeu) aviatAturat(c, s.getString("ultim", ""), g.optString("color"));
	}
}
