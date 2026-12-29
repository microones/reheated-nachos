package cat.microones.reheatednachos;

import android.app.job.*;
import android.content.*;

/**
 * El que es fa amb l'app tancada, quan hi ha connexió: enviar els canvis pendents (de seguida que es pot) i, mentre hi
 * ha un plat en marxa, mirar cada quart d'hora (el mínim que deixa Android) si s'ha aturat o canviat en un altre
 * dispositiu, perquè la notificació no quedi vella. Totes dues coses les fa la pàgina, oberta un moment sense ensenyar-la.
 */
public class Feina extends JobService {
	static void programa(Context c) {
		c.getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(1, new ComponentName(c, Feina.class))
			.setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setBackoffCriteria(30_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL).setPersisted(true).build());
	}
	private static final int REVISA = 2;
	static void revisa(Context c, boolean hiHaPlat) {
		JobScheduler j = c.getSystemService(JobScheduler.class);
		if (!hiHaPlat) { j.cancel(REVISA); return; }
		// (si ja hi és, no es torna a posar: començaria a comptar de nou)
		if (j.getPendingJob(REVISA) == null) j.schedule(new JobInfo.Builder(REVISA, new ComponentName(c, Feina.class))
			.setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(15 * 60_000).setPersisted(true).build());
	}
	@Override public boolean onStartJob(JobParameters p) {
		// amb l'app oberta, ja ho fa ella
		if (Principal.esVeu) return false;
		Pagina.enSegonPla(this, 45_000, (fet) -> jobFinished(p, !fet && p.getJobId() != REVISA));
		return true;
	}
	@Override public boolean onStopJob(JobParameters p) { return true; }
}
