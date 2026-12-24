import 'package:flutter/material.dart';

ThemeData doorTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: const Color(0xFF2F6F8F),
    brightness: Brightness.dark,
  );
  return ThemeData(
    colorScheme: scheme,
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size(64, 56),
        textStyle: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(minimumSize: const Size(64, 56)),
    ),
  );
}

/// Result colours are fixed: they mean the same thing in any theme.
const admitColor = Color(0xFF1B7F3B);
const checkColor = Color(0xFFFFB300);
const refuseColor = Color(0xFFB3261E);
