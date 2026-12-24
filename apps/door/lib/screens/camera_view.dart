import 'dart:async';

import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

/// A code still in front of the camera keeps being reported, so it counts
/// again only after it has been out of sight for a while. A code that was
/// not taken stays new, or the next person would have to hold theirs up twice.
class ReadFilter {
  ReadFilter({DateTime Function()? now}) : _now = now ?? DateTime.now;

  final DateTime Function() _now;
  String? _last;
  DateTime? _seen;

  void read(String code, bool Function(String) take) {
    final now = _now();
    final held =
        code == _last && now.difference(_seen!) < const Duration(seconds: 2);
    if (!held && !take(code)) return;
    _last = code;
    _seen = now;
  }
}

class CameraView extends StatefulWidget {
  const CameraView({super.key, required this.onCode});

  final bool Function(String) onCode;

  @override
  State<CameraView> createState() => _CameraViewState();
}

class _CameraViewState extends State<CameraView> {
  final _camera = MobileScannerController(
    formats: const [BarcodeFormat.qrCode],
  );
  final _filter = ReadFilter();
  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    // A controller of our own is not paused and resumed by the widget.
    _lifecycle = AppLifecycleListener(
      onHide: () => unawaited(_camera.stop()),
      onShow: () => unawaited(_camera.start().catchError((_) {})),
    );
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    unawaited(_camera.dispose());
    super.dispose();
  }

  void _detected(BarcodeCapture capture) {
    for (final barcode in capture.barcodes) {
      final code = barcode.rawValue;
      if (code != null) _filter.read(code, widget.onCode);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Stack(
      fit: StackFit.expand,
      children: [
        MobileScanner(
          controller: _camera,
          onDetect: _detected,
          errorBuilder: (context, error) => _NoCamera(error.errorCode),
        ),
        Positioned(
          right: 12,
          bottom: 12,
          child: ValueListenableBuilder(
            valueListenable: _camera,
            builder: (context, camera, _) =>
                camera.torchState == TorchState.unavailable
                ? const SizedBox.shrink()
                : IconButton.filled(
                    tooltip: 'Torch',
                    iconSize: 32,
                    onPressed: _camera.toggleTorch,
                    icon: Icon(
                      camera.torchState == TorchState.on
                          ? Icons.flash_on
                          : Icons.flash_off,
                    ),
                  ),
          ),
        ),
      ],
    );
  }
}

class _NoCamera extends StatelessWidget {
  const _NoCamera(this.code);

  final MobileScannerErrorCode code;

  @override
  Widget build(BuildContext context) {
    final reason = code == MobileScannerErrorCode.permissionDenied
        ? 'Camera permission is off. Allow it in the phone\'s settings'
        : 'The camera is not available';
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: Text(
          '$reason, or type or paste the ticket below.',
          textAlign: TextAlign.center,
          style: Theme.of(context).textTheme.titleMedium,
        ),
      ),
    );
  }
}
