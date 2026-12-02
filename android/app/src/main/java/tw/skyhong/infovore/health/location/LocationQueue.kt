package tw.skyhong.infovore.health.location

import android.content.Context
import tw.skyhong.infovore.health.DestinationChange
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import java.util.UUID

/**
 * Fixes waiting for one destination, stored under `noBackupFilesDir`. Each line prefixes the
 * encoded fix with a unique ID so trimming and appends can continue during an HTTP request
 * without changing which records its acknowledgement removes. All access uses one process-wide lock.
 */
class LocationQueue(context: Context, endpoint: String) {
    private val directory = context.noBackupFilesDir
    private val file = File(directory, queueName(endpoint))

    fun add(fix: LocationFix): Unit = synchronized(LOCK) {
        file.appendText("${UUID.randomUUID()},${LocationJson.encodeLine(fix)}\n")
        val appends = (appendsSinceTrim[file] ?: 0) + 1
        if (appends >= TRIM_INTERVAL) {
            appendsSinceTrim.remove(file)
            val all = lines()
            if (all.size > MAX_LINES) rewrite(all.takeLast(MAX_LINES))
        } else {
            appendsSinceTrim[file] = appends
        }
    }

    fun size(): Int = synchronized(LOCK) { lines().size }

    fun hasPending(): Boolean = synchronized(LOCK) { file.length() > 0 }

    fun hasPendingForOtherDestinations(): Boolean = synchronized(LOCK) {
        directory.listFiles { entry ->
            entry != file && entry.name.startsWith(FILE_PREFIX) && entry.name.endsWith(FILE_SUFFIX)
        }.orEmpty().any { it.length() > 0 }
    }

    internal class Batch(val fixes: List<LocationFix>, internal val lines: List<String>)

    internal fun peek(max: Int): Batch = synchronized(LOCK) {
        val head = lines().take(max)
        Batch(head.mapNotNull { LocationJson.decodeLine(it.substringAfter(',', "")) }, head)
    }

    /** Removes the acknowledged rows that are still queued. Unreadable rows in the batch are discarded as before. */
    internal fun acknowledge(batch: Batch) = synchronized(LOCK) {
        val acknowledged = batch.lines.toHashSet()
        rewrite(lines().filterNot(acknowledged::contains))
    }

    private fun lines(): List<String> = if (file.exists()) file.readLines().filter(String::isNotBlank) else emptyList()

    private fun rewrite(lines: List<String>) {
        if (lines.isEmpty()) {
            Files.deleteIfExists(file.toPath())
            appendsSinceTrim.remove(file)
            return
        }
        val temp = File(directory, "${file.name}.tmp")
        temp.writeText(lines.joinToString("\n", postfix = "\n"))
        Files.move(temp.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
    }

    companion object {
        // Older versions never recorded the destination. Leave the file intact and outside all drains.
        internal const val LEGACY_FILE_NAME = "location-queue.csv"
        private const val FILE_PREFIX = "location-queue-"
        private const val FILE_SUFFIX = ".csv"
        const val MAX_LINES = 50_000
        private const val TRIM_INTERVAL = 500
        private val LOCK = Any()
        private val appendsSinceTrim = mutableMapOf<File, Int>()

        internal fun hasLegacyFixes(context: Context): Boolean =
            File(context.noBackupFilesDir, LEGACY_FILE_NAME).length() > 0

        private fun queueName(endpoint: String): String {
            val hash = MessageDigest.getInstance("SHA-256")
                .digest(DestinationChange.normalize(endpoint).encodeToByteArray())
                .joinToString("") { "%02x".format(it) }
            return "$FILE_PREFIX$hash$FILE_SUFFIX"
        }
    }
}
