/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
package com.heyvo.app

import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import java.io.File
import java.security.MessageDigest

class HeyvoAppUpdateModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "HeyvoAppUpdate"

  @ReactMethod
  fun getInstallerPackageName(promise: Promise) {
    try {
      val pm = reactContext.packageManager
      val pkgName = reactContext.packageName
      val installer = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        pm.getInstallSourceInfo(pkgName).installingPackageName
      } else {
        @Suppress("DEPRECATION")
        pm.getInstallerPackageName(pkgName)
      }
      promise.resolve(installer ?: "")
    } catch (e: Exception) {
      promise.resolve("")
    }
  }

  @ReactMethod
  fun canRequestPackageInstalls(promise: Promise) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      promise.resolve(reactContext.packageManager.canRequestPackageInstalls())
    } else {
      promise.resolve(true)
    }
  }

  @ReactMethod
  fun openInstallPermissionSettings(promise: Promise) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val intent = Intent(
          Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
          Uri.parse("package:${reactContext.packageName}")
        ).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(intent)
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("E_SETTINGS", e.message, e)
    }
  }

  @ReactMethod
  fun verifyAndInstallApk(rawPath: String, promise: Promise) {
    try {
      val cleanPath = if (rawPath.startsWith("file://")) {
        Uri.parse(rawPath).path ?: rawPath.removePrefix("file://")
      } else {
        rawPath
      }
      val apkFile = File(cleanPath)
      if (!apkFile.exists() || !apkFile.isFile || apkFile.length() < 1024) {
        promise.reject("E_APK_MISSING", "Downloaded APK file is missing or incomplete.")
        return
      }

      val pm = reactContext.packageManager
      val pkgName = reactContext.packageName

      val archiveInfo = getArchivePackageInfo(pm, apkFile.absolutePath)
      if (archiveInfo == null) {
        promise.reject("E_APK_INVALID", "Could not parse APK package metadata.")
        return
      }
      if (archiveInfo.packageName != pkgName) {
        promise.reject(
          "E_PACKAGE_MISMATCH",
          "APK package ID (${archiveInfo.packageName}) does not match $pkgName."
        )
        return
      }

      val installedSigs = getSigningCertDigests(getInstalledPackageInfo(pm, pkgName))
      val archiveSigs = getSigningCertDigests(archiveInfo)
      if (installedSigs.isEmpty() || archiveSigs.isEmpty() || installedSigs.intersect(archiveSigs).isEmpty()) {
        promise.reject(
          "E_SIGNATURE_MISMATCH",
          "APK signing certificate does not match the installed HEYVO application."
        )
        return
      }

      val authority = "$pkgName.fileprovider"
      val contentUri = FileProvider.getUriForFile(reactContext, authority, apkFile)
      val installIntent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(contentUri, "application/vnd.android.package-archive")
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      reactContext.startActivity(installIntent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("E_INSTALL_FAILED", e.message ?: "Unable to launch Android installer.", e)
    }
  }

  private fun getInstalledPackageInfo(pm: PackageManager, pkgName: String): PackageInfo {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      pm.getPackageInfo(pkgName, PackageManager.GET_SIGNING_CERTIFICATES)
    } else {
      @Suppress("DEPRECATION")
      pm.getPackageInfo(pkgName, PackageManager.GET_SIGNATURES)
    }
  }

  private fun getArchivePackageInfo(pm: PackageManager, apkPath: String): PackageInfo? {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      pm.getPackageArchiveInfo(apkPath, PackageManager.GET_SIGNING_CERTIFICATES)
    } else {
      @Suppress("DEPRECATION")
      pm.getPackageArchiveInfo(apkPath, PackageManager.GET_SIGNATURES)
    }
  }

  private fun getSigningCertDigests(info: PackageInfo): Set<String> {
    val result = mutableSetOf<String>()
    val md = MessageDigest.getInstance("SHA-256")
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      val signingInfo = info.signingInfo ?: return result
      val signers = if (signingInfo.hasMultipleSigners()) {
        signingInfo.apkContentsSigners
      } else {
        signingInfo.signingCertificateHistory
      }
      signers?.forEach { sig ->
        val digest = md.digest(sig.toByteArray()).joinToString("") { "%02x".format(it) }
        result.add(digest)
      }
    } else {
      @Suppress("DEPRECATION")
      info.signatures?.forEach { sig ->
        val digest = md.digest(sig.toByteArray()).joinToString("") { "%02x".format(it) }
        result.add(digest)
      }
    }
    return result
  }
}

class HeyvoAppUpdatePackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(HeyvoAppUpdateModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
