import 'dart:io';

import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

/// Where an export is written and how it leaves the app.
abstract interface class ExportShare {
  Future<Directory> folder();

  /// False when the fan closed the sheet without sharing.
  Future<bool> share(File file);
}

class SystemExportShare implements ExportShare {
  const SystemExportShare();

  @override
  Future<Directory> folder() => getTemporaryDirectory();

  @override
  Future<bool> share(File file) async {
    final result = await SharePlus.instance.share(
      ShareParams(files: [XFile(file.path, mimeType: 'application/json')]),
    );
    return result.status == ShareResultStatus.success;
  }
}
