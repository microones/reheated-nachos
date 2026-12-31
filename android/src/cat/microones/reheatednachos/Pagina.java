package cat.microones.reheatednachos;

import android.annotation.SuppressLint;
import android.app.NotificationManager;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.util.Log;
import android.webkit.*;
import org.json.*;

/**
 * La web de l'app dins d'un WebView, i el canal per parlar-hi. La fan servir la pantalla (Principal) i, amb l'app
 * tancada, els botons de la notificació i l'enviament de canvis pendents, que l'obren un moment sense ensenyar-la.
 * El canal (postWebMessage) només s'entrega a una pàgina del nostre domini. Els missatges són a public/js/avisos.js.
 */
class Pagina {
	/** Versió del canal: s'apuja quan se n'afegeix un missatge. La web la llegeix al nom del navegador. */
	private static final int VERSIO = 1;
	private static final Uri ORIGEN = Uri.parse(BuildConfig.ORIGEN);
	static final String BASE = BuildConfig.ORIGEN + "/app/";
	/** La que és oberta ara, si n'hi ha cap. */
	static Pagina oberta;

	interface Escolta { void demana(String que); void aspecte(String fons, boolean fosc); void llesta(int pendents); }

	final WebView web;
	private final Context context;
	private final Escolta escolta;
	private WebMessagePort canal;

	@SuppressLint("SetJavaScriptEnabled")
	Pagina(Context c, Escolta e) {
		context = c.getApplicationContext();
		escolta = e;
		WebView.setWebContentsDebuggingEnabled(BuildConfig.PROVES);
		web = new WebView(c);
		WebSettings s = web.getSettings();
		s.setJavaScriptEnabled(true);
		s.setDomStorageEnabled(true);
		s.setAllowFileAccess(false);
		s.setAllowContentAccess(false);
		s.setMediaPlaybackRequiresUserGesture(false);
		// ampliar amb els dits, com al navegador (per defecte el WebView ho ignora), sense els botons + i - antics
		s.setBuiltInZoomControls(true);
		s.setDisplayZoomControls(false);
		s.setUserAgentString(s.getUserAgentString() + " ReheatedNachosAndroid/" + VERSIO);
	}

	static boolean esNostra(Uri u) {
		return u != null && ORIGEN.getScheme().equals(u.getScheme()) && ORIGEN.getEncodedAuthority().equals(u.getEncodedAuthority())
			&& u.getPath() != null && u.getPath().startsWith("/app/");
	}

	/** Cada cop que s'acaba de carregar: un canal nou. El bo és el que la pàgina contesta. */
	void connecta() {
		if (!esNostra(Uri.parse(String.valueOf(web.getUrl())))) return;
		WebMessagePort[] p = web.createWebMessageChannel();
		p[0].setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
			@Override public void onMessage(WebMessagePort port, WebMessage m) {
				try { rep(port, new JSONObject(m.getData())); } catch (JSONException e) { Log.e("NACHOS", "missatge", e); }
			}
		}, new Handler(Looper.getMainLooper()));
		web.postWebMessage(new WebMessage("", new WebMessagePort[]{ p[1] }), ORIGEN);
	}

	private void rep(WebMessagePort port, JSONObject m) throws JSONException {
		String tipus = m.optString("tipus");
		if (tipus.equals("hola")) {
			canal = port;
			oberta = this;
			escolta.aspecte(m.optString("fons"), m.optBoolean("fosc"));
			permisos();
			botons();
			return;
		}
		if (port != canal) return;
		if (m.has("vist")) Botons.vistos(context, m.getLong("vist"));
		if (tipus.equals("demana")) escolta.demana(m.optString("que"));
		if (tipus.equals("guio")) {
			// (si s'ha premut un altre botó mentrestant, aquest guió ja és vell: n'arribarà un de nou)
			if (Botons.pendents(context).length() > 0) return;
			Avisos.guio(context, m);
			CookieManager.getInstance().flush();
			int pendents = m.optInt("pendents");
			if (pendents > 0) Feina.programa(context);
			Feina.revisa(context, m.getJSONArray("fases").length() > 0);
			escolta.llesta(pendents);
		}
	}

	private void envia(JSONObject m) { if (canal != null) canal.postMessage(new WebMessage(m.toString())); }

	void botons() {
		JSONArray l = Botons.pendents(context);
		try { if (l.length() > 0) envia(new JSONObject().put("tipus", "botons").put("llista", l)); } catch (JSONException e) { throw new RuntimeException(e); }
	}

	/** Si el mòbil és en mode fosc. */
	static boolean mobilFosc(Context c) {
		return (c.getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES;
	}

	/** Els permisos i el mode (clar o fosc) del mòbil: en obrir la pàgina, en tornar-hi i cada cop que el mode canvia. */
	void permisos() {
		NotificationManager nm = context.getSystemService(NotificationManager.class);
		try {
			JSONObject m = new JSONObject().put("tipus", "permisos").put("notificacions", nm.areNotificationsEnabled())
				.put("alarmes", Avisos.potSerExacta(context)).put("fosc", mobilFosc(context))
				.put("bateria", context.getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(context.getPackageName()));
			// (només si el mòbil en sap: si no, no es diu res)
			if (Build.VERSION.SDK_INT >= 36 && Principal.ajustosDirecte(context).resolveActivity(context.getPackageManager()) != null) m.put("directe", nm.canPostPromotedNotifications());
			envia(m);
		} catch (JSONException e) { throw new RuntimeException(e); }
	}

	void tanca() {
		if (oberta == this) oberta = null;
		canal = null;
		web.destroy();
	}

	// ---- amb l'app tancada ----
	/** Obre la pàgina sense ensenyar-la perquè faci el que hi ha pendent; `fi` rep si ha quedat tot fet. */
	static void enSegonPla(Context c, long limit, java.util.function.Consumer<Boolean> fi) {
		Handler h = new Handler(Looper.getMainLooper());
		Pagina[] p = { null };
		boolean[] acabat = { false };
		java.util.function.Consumer<Boolean> acaba = (be) -> {
			if (acabat[0]) return;
			acabat[0] = true;
			// un moment més, perquè la pàgina acabi d'escriure el que desa
			h.postDelayed(() -> { p[0].tanca(); fi.accept(be); }, 300);
		};
		p[0] = new Pagina(c.getApplicationContext(), new Escolta() {
			public void demana(String que) { }
			public void aspecte(String fons, boolean fosc) { }
			public void llesta(int pendents) { acaba.accept(pendents == 0); }
		});
		p[0].web.setWebViewClient(new WebViewClient() {
			@Override public void onPageFinished(WebView w, String url) { p[0].connecta(); }
			@Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) { return !esNostra(r.getUrl()); }
			@Override public boolean onRenderProcessGone(WebView w, RenderProcessGoneDetail d) { acaba.accept(false); return true; }
		});
		p[0].web.loadUrl(BASE);
		h.postDelayed(() -> acaba.accept(false), limit);
	}
}
