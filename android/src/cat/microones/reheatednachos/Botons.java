package cat.microones.reheatednachos;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.*;

/** Els botons de la notificació que s'han premut i que la pàgina encara no ha vist, amb l'hora. */
class Botons {
	private static SharedPreferences desat(Context c) { return c.getSharedPreferences("botons", Context.MODE_PRIVATE); }

	static synchronized JSONArray pendents(Context c) {
		try { return new JSONArray(desat(c).getString("llista", "[]")); } catch (JSONException e) { return new JSONArray(); }
	}
	static synchronized void afegeix(Context c, String id) throws JSONException {
		long n = desat(c).getLong("n", 0) + 1;
		JSONArray l = pendents(c).put(new JSONObject().put("n", n).put("uid", java.util.UUID.randomUUID().toString()).put("id", id).put("at", System.currentTimeMillis()));
		desat(c).edit().putLong("n", n).putString("llista", l.toString()).commit();
	}
	/** La pàgina ja els té desats fins al número n. */
	static synchronized void vistos(Context c, long n) throws JSONException {
		JSONArray l = pendents(c), queden = new JSONArray();
		for (int i = 0; i < l.length(); i++) if (l.getJSONObject(i).getLong("n") > n) queden.put(l.get(i));
		if (queden.length() != l.length()) desat(c).edit().putString("llista", queden.toString()).commit();
	}
}
