package cat.microones.reheatednachos;

import android.app.PendingIntent;
import android.content.*;
import android.net.Uri;
import android.util.Log;
import org.json.*;

/** Les alarmes i els botons de la notificació. Funciona amb l'app tancada. */
public class Receptor extends BroadcastReceiver {
	static PendingIntent intent(Context c, String accio, String id, String boto) {
		// l'adreça fa que cada botó sigui diferent
		Intent i = new Intent(c, Receptor.class).setAction(accio).setData(Uri.fromParts("nachos", accio + id, null)).putExtra("id", id).putExtra("boto", boto);
		return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
	}

	@Override public void onReceive(Context c, Intent i) {
		String accio = String.valueOf(i.getAction()), id = i.getStringExtra("id");
		if (accio.equals("fase")) Avisos.mostra(c);
		if (accio.equals("treta")) Avisos.treta(c, id);
		if (!accio.equals("boto")) return;
		try {
			// primer es desa, amb l'hora: passi el que passi després, no es perd
			Botons.afegeix(c, id);
			Avisos.efecte(c, new JSONObject(i.getStringExtra("boto")));
		} catch (JSONException e) { Log.e("NACHOS", "botó", e); return; }
		if (Pagina.oberta != null) { Pagina.oberta.botons(); Feina.programa(c); return; }
		// el sistema dona 10 segons; si no n'hi ha prou, ho acabarà la feina programada
		PendingResult r = goAsync();
		Pagina.enSegonPla(c, 8500, (fet) -> { if (!fet) Feina.programa(c); r.finish(); });
	}
}
