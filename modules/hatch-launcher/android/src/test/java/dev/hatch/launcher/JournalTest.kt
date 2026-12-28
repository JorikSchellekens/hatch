package dev.hatch.launcher

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class JournalTest {
  @get:Rule val tmp = TemporaryFolder()

  @Test fun rollbackRestoresReplacedFilesAndRemovesAddedOnes() {
    val project = tmp.newFolder("project")
    val strings = File(project, "tree/res/values/strings.xml").apply { parentFile.mkdirs(); writeText("old") }
    val overlay = tmp.newFolder("overlay")
    val edit = File(overlay, "strings.xml").apply { writeText("new") }
    val added = File(overlay, "extra.xml").apply { writeText("added") }

    val journal = Journal(project)
    journal.begin()
    journal.replace("res/values/strings.xml", edit)
    journal.replace("res/values/extra.xml", added)
    assertEquals("new", strings.readText())
    // A crash here: a fresh Journal (as after a restart) still puts the tree back.
    Journal(project).rollback()
    assertEquals("old", strings.readText())
    assertFalse(File(project, "tree/res/values/extra.xml").exists())
    assertFalse(File(project, "journal").exists())
    assertEquals("new", edit.readText())
  }

  @Test fun commitKeepsTheChanges() {
    val project = tmp.newFolder("project")
    val strings = File(project, "tree/strings.xml").apply { parentFile.mkdirs(); writeText("old") }
    val edit = tmp.newFile("edit.xml").apply { writeText("new") }
    val journal = Journal(project)
    journal.begin()
    journal.replace("strings.xml", edit)
    journal.commit()
    Journal(project).rollback()
    assertEquals("new", strings.readText())
  }

  /** Undo of the last change (ApkCopies.undo): keep() holds what it replaced, a rollback of that puts it back. */
  @Test fun keptChangeCanBeUndone() {
    val project = tmp.newFolder("project")
    val strings = File(project, "tree/strings.xml").apply { parentFile.mkdirs(); writeText("old") }
    val edit = tmp.newFile("edit.xml").apply { writeText("new") }
    val extra = tmp.newFile("extra.xml").apply { writeText("added") }
    val journal = Journal(project)
    journal.begin()
    journal.replace("strings.xml", edit)
    journal.replace("extra.xml", extra)
    journal.keep(File(project, "undo"), "base")
    assertFalse(File(project, "journal").exists())
    // A later failed build's rollback does not touch the kept change.
    Journal(project).rollback()
    assertEquals("new", strings.readText())
    assertEquals("base", File(project, "undo/rev").readText())
    Journal(project, "undo").rollback()
    assertEquals("old", strings.readText())
    assertFalse(File(project, "tree/extra.xml").exists())
    assertFalse(File(project, "undo").exists())
  }
}
