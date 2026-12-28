package dev.hatch.launcher

import android.content.pm.PackageInstaller
import org.junit.Assert.assertEquals
import org.junit.Test

/** Android's install answer to the outcome that ends a change's turn (runtime/androidTurn.ts). */
class CopyInstallResultsTest {
  @Test
  fun outcomes() {
    assertEquals("installed", CopyInstallResults.outcome(PackageInstaller.STATUS_SUCCESS))
    assertEquals("waiting", CopyInstallResults.outcome(PackageInstaller.STATUS_PENDING_USER_ACTION))
    assertEquals("cancelled", CopyInstallResults.outcome(PackageInstaller.STATUS_FAILURE_ABORTED))
    assertEquals("failed", CopyInstallResults.outcome(PackageInstaller.STATUS_FAILURE_CONFLICT))
    assertEquals("failed", CopyInstallResults.outcome(PackageInstaller.STATUS_FAILURE))
  }
}
