package cat.microones.reheatednachos;

import android.content.*;

/** El mòbil s'ha reiniciat, l'app s'ha actualitzat o l'hora ha canviat: la notificació i l'alarma s'han de tornar a posar. */
public class Sistema extends BroadcastReceiver {
	@Override public void onReceive(Context c, Intent i) { Avisos.refa(c); }
}
