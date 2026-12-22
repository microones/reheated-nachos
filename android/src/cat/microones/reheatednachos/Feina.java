package cat.microones.reheatednachos;

import android.app.job.*;
import android.content.*;

/** Hi ha canvis pendents d'enviar: quan hi hagi connexió, Android ho engega encara que l'app estigui tancada. */
public class Feina extends JobService {
	static void programa(Context c) {
		c.getSystemService(JobScheduler.class).schedule(new JobInfo.Builder(1, new ComponentName(c, Feina.class))
			.setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setBackoffCriteria(30_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL).setPersisted(true).build());
	}
	@Override public boolean onStartJob(JobParameters p) {
		// amb l'app oberta, ja ho fa ella
		if (Principal.esVeu) return false;
		Pagina.enSegonPla(this, 45_000, (fet) -> jobFinished(p, !fet));
		return true;
	}
	@Override public boolean onStopJob(JobParameters p) { return true; }
}
