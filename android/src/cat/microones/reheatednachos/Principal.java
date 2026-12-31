package cat.microones.reheatednachos;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.*;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import android.window.OnBackInvokedDispatcher;

/** L'única pantalla: la web, a tota la finestra. */
public class Principal extends Activity implements Pagina.Escolta {
	/** Si l'app es veu ara mateix: llavors els sons els fa la pàgina. */
	static boolean esVeu;
	private static final int FOTO = 1, PERMIS = 2;
	private static final int FOSC = 0xff151515;   // el fons de la web en mode fosc (--fons)
	private Pagina pagina;
	private FrameLayout marc;
	private View senseXarxa;
	private ValueCallback<Uri[]> triaFoto;
	private int fons;
	private boolean fosca;

	@Override protected void onCreate(Bundle b) {
		super.onCreate(b);
		marc = new FrameLayout(this);
		// fins que la pàgina digui com és: el mode del mòbil o, si a la configuració se n'havia triat un altre, aquell
		boolean fosc = getSharedPreferences("app", MODE_PRIVATE).getBoolean("triat", Pagina.mobilFosc(this));
		pinta(fosc ? FOSC : Color.WHITE, fosc);
		// la pàgina, sense quedar mai a sota de les barres del sistema ni del teclat
		marc.setOnApplyWindowInsetsListener((v, i) -> {
			if (Build.VERSION.SDK_INT >= 30) {
				Insets s = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
				v.setPadding(s.left, s.top, s.right, s.bottom);
				return WindowInsets.CONSUMED;
			}
			v.setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(), i.getSystemWindowInsetRight(), i.getSystemWindowInsetBottom());
			return i.consumeSystemWindowInsets();
		});
		if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
		setContentView(marc);
		if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::enrere);
		obre(adreca(getIntent()));
	}

	private void obre(String url) {
		marc.removeAllViews();
		if (pagina != null) pagina.tanca();
		pagina = new Pagina(this, this);
		WebView w = pagina.web;
		w.setBackgroundColor(fons);   // que no faci un llampec blanc mentre carrega
		w.setWebViewClient(new WebViewClient() {
			private boolean falla;
			@Override public void onPageStarted(WebView v, String u, Bitmap i) { falla = false; }
			@Override public void onPageFinished(WebView v, String u) {
				senseXarxa.setVisibility(falla ? View.VISIBLE : View.GONE);
				if (!falla) pagina.connecta();
				else torna(v);
			}
			// (només el primer cop: després, sense connexió, la pàgina surt de la còpia)
			@Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) { if (r.isForMainFrame()) falla = true; }
			// tot el que no és l'app s'obre al navegador
			@Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
				Uri u = r.getUrl();
				if (Pagina.esNostra(u)) return false;
				if ("https".equals(u.getScheme()) || "http".equals(u.getScheme()) || "mailto".equals(u.getScheme())) obreFora(new Intent(Intent.ACTION_VIEW, u));
				return true;
			}
			@Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { obre(Pagina.BASE); return true; }
		});
		w.setWebChromeClient(new WebChromeClient() {
			@Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
				if (triaFoto != null) triaFoto.onReceiveValue(null);
				triaFoto = cb;
				try { startActivityForResult(p.createIntent(), FOTO); return true; }
				catch (ActivityNotFoundException e) { triaFoto = null; return false; }
			}
		});
		// el CSV: el baixa el sistema, amb la sessió de l'app, a la carpeta de baixades
		w.setDownloadListener((u, ua, cd, mime, mida) -> {
			if (!Pagina.esNostra(Uri.parse(u))) return;
			String nom = URLUtil.guessFileName(u, cd, mime);
			getSystemService(DownloadManager.class).enqueue(new DownloadManager.Request(Uri.parse(u))
				.addRequestHeader("Cookie", CookieManager.getInstance().getCookie(u)).setMimeType(mime).setTitle(nom)
				.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, nom)
				.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED));
			Toast.makeText(this, "s'està baixant " + nom, Toast.LENGTH_SHORT).show();
		});
		marc.addView(w);
		senseXarxa = pantallaSenseXarxa();
		marc.addView(senseXarxa);
		w.loadUrl(url);
	}

	/** Mentre es veu la pantalla de sense xarxa, es torna a provar sol cada 5 segons. */
	private void torna(WebView v) {
		v.removeCallbacks(prova);
		v.postDelayed(prova, 5000);
	}
	private final Runnable prova = () -> {
		if (senseXarxa.getVisibility() != View.VISIBLE) return;
		if (esVeu) pagina.web.reload(); else torna(pagina.web);
	};

	private View pantallaSenseXarxa() {
		int dp = (int) getResources().getDisplayMetrics().density, text = fosca ? 0xffececec : Color.BLACK;
		LinearLayout l = new LinearLayout(this);
		l.setOrientation(LinearLayout.VERTICAL);
		l.setGravity(Gravity.CENTER);
		l.setBackgroundColor(fons);
		l.setVisibility(View.GONE);
		l.setPadding(24 * dp, 24 * dp, 24 * dp, 24 * dp);
		TextView t = new TextView(this);
		t.setText("el primer cop cal connexió a internet.");
		t.setTextColor(text);
		t.setGravity(Gravity.CENTER);
		t.setLineSpacing(0, 1.3f);
		t.setTextSize(17);
		t.setTypeface(Typeface.SERIF);
		Button b = new Button(this);
		b.setText("torna-ho a provar");
		b.setAllCaps(false);
		// com els botons de la web: una vora fina, sense ombra
		android.graphics.drawable.GradientDrawable vora = new android.graphics.drawable.GradientDrawable();
		vora.setStroke(Math.max(1, dp), text);
		b.setBackground(new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(0x44888888), vora, null));
		b.setStateListAnimator(null);
		b.setTextColor(text);
		b.setTextSize(17);
		b.setTypeface(Typeface.SERIF);
		b.setMinHeight(48 * dp);
		b.setPadding(20 * dp, 10 * dp, 20 * dp, 10 * dp);
		b.setOnClickListener((v) -> pagina.web.reload());
		l.addView(t, new LinearLayout.LayoutParams(-2, -2));
		LinearLayout.LayoutParams lloc = new LinearLayout.LayoutParams(-2, -2);
		lloc.topMargin = 24 * dp;
		l.addView(b, lloc);
		return l;
	}

	// un enllaç dels correus (confirmar el compte, contrasenya nova...), o l'app
	private static String adreca(Intent i) {
		return i != null && Intent.ACTION_VIEW.equals(i.getAction()) && Pagina.esNostra(i.getData()) ? i.getData().toString() : Pagina.BASE;
	}
	@Override protected void onNewIntent(Intent i) {
		super.onNewIntent(i);
		if (Intent.ACTION_VIEW.equals(i.getAction())) pagina.web.loadUrl(adreca(i));
	}

	/** Primer, la pàgina: si hi ha un pop-up obert, el tanca (enrereApp, a public/js/avisos.js). Si no, la pàgina d'abans. */
	private void enrere() {
		WebView w = pagina.web;
		w.evaluateJavascript("typeof enrereApp === 'function' && enrereApp()", (fet) -> {
			if ("true".equals(fet) || w != pagina.web) return;
			if (w.canGoBack()) w.goBack(); else moveTaskToBack(true);
		});
	}
	@Override public void onBackPressed() { enrere(); }   // Android 12 i anteriors

	@Override protected void onResume() { super.onResume(); esVeu = true; pagina.web.onResume(); pagina.permisos(); }
	@Override protected void onPause() { esVeu = false; pagina.web.onPause(); CookieManager.getInstance().flush(); super.onPause(); }
	// el mòbil ha passat de clar a fosc (o al revés) amb l'app oberta
	@Override public void onConfigurationChanged(android.content.res.Configuration c) { super.onConfigurationChanged(c); pagina.permisos(); }
	@Override protected void onDestroy() { pagina.tanca(); super.onDestroy(); }

	@Override protected void onActivityResult(int que, int resultat, Intent dades) {
		if (que != FOTO || triaFoto == null) return;
		triaFoto.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultat, dades));
		triaFoto = null;
	}
	@Override public void onRequestPermissionsResult(int que, String[] p, int[] r) { pagina.permisos(); }

	private void obreFora(Intent i) { try { startActivity(i); } catch (ActivityNotFoundException e) { /* cap app que ho obri */ } }
	static Intent ajustosDirecte(Context c) { return new Intent("android.settings.APP_NOTIFICATION_PROMOTION_SETTINGS").putExtra(Settings.EXTRA_APP_PACKAGE, c.getPackageName()); }

	// ---- el que demana la pàgina ----
	@Override public void demana(String que) {
		if (que.equals("directe")) obreFora(ajustosDirecte(this));
		if (que.equals("alarmes") && Build.VERSION.SDK_INT >= 31) obreFora(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.fromParts("package", getPackageName(), null)));
		if (que.equals("bateria")) obreFora(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null)));
		if (!que.equals("notificacions")) return;
		SharedPreferences s = getSharedPreferences("app", MODE_PRIVATE);
		String permis = Manifest.permission.POST_NOTIFICATIONS;
		// Android només ho pregunta un parell de vegades: després, als ajustos
		if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(permis) != PackageManager.PERMISSION_GRANTED && (!s.getBoolean("demanat", false) || shouldShowRequestPermissionRationale(permis))) {
			s.edit().putBoolean("demanat", true).apply();
			requestPermissions(new String[]{ permis }, PERMIS);
		} else obreFora(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
	}
	@Override public void aspecte(String fons, boolean fosc) {
		java.util.regex.Matcher m = java.util.regex.Pattern.compile("rgb\\((\\d{1,3}), (\\d{1,3}), (\\d{1,3})\\)").matcher(fons);
		pinta(m.matches() ? Color.rgb(Integer.parseInt(m.group(1)), Integer.parseInt(m.group(2)), Integer.parseInt(m.group(3))) : fosc ? FOSC : Color.WHITE, fosc);
		// si no és el mode del mòbil, és que s'ha triat a la configuració: el proper cop s'obre així
		SharedPreferences.Editor e = getSharedPreferences("app", MODE_PRIVATE).edit();
		(fosc == Pagina.mobilFosc(this) ? e.remove("triat") : e.putBoolean("triat", fosc)).apply();
	}
	/** El fons i les barres del mòbil (la de l'hora i la dels botons de navegació), del mateix color que la pàgina. */
	private void pinta(int color, boolean fosc) {
		fons = color;
		fosca = fosc;
		marc.setBackgroundColor(color);
		if (pagina != null) pagina.web.setBackgroundColor(color);
		Window w = getWindow();
		w.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(color));
		// a partir d'Android 15 les barres són transparents i s'hi veu el fons; abans, s'han de pintar
		if (Build.VERSION.SDK_INT < 35) { w.setStatusBarColor(color); w.setNavigationBarColor(color); }
		// (sense el vel que Android posa a sota dels tres botons)
		w.setNavigationBarContrastEnforced(false);
		w.setStatusBarContrastEnforced(false);
		int clares = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR, ara = w.getDecorView().getSystemUiVisibility();
		w.getDecorView().setSystemUiVisibility(fosc ? ara & ~clares : ara | clares);
	}
	@Override public void llesta(int pendents) { }
}
