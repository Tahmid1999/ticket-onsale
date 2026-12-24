import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/api.dart';
import '../core/live_socket.dart';
import '../core/server_clock.dart';
import '../core/session.dart';
import '../core/socket_io_channel.dart';
import '../core/wallet.dart';
import 'card_sheet.dart';
import 'export_share.dart';
import 'language.dart';
import 'screen_light.dart';

const _apiUrl = String.fromEnvironment(
  'API_URL',
  defaultValue: 'https://tickets-api.tahmidalavi.com',
);

/// Tells when the guest cookie changes, so the socket can shake hands again.
class GuestStore implements SecretStore {
  GuestStore(this._inner);

  final SecretStore _inner;
  final _changes = StreamController<void>.broadcast();

  Stream<void> get changes => _changes.stream;

  @override
  Future<String?> read(String key) => _inner.read(key);

  @override
  Future<void> write(String key, String value) async {
    final before = await _inner.read(key);
    await _inner.write(key, value);
    if (before != value) _changes.add(null);
  }

  @override
  Future<void> delete(String key) async {
    await _inner.delete(key);
    _changes.add(null);
  }
}

typedef SocketOpener =
    LiveSocket Function(Uri base, Map<String, String> headers);

const _stripeKey = String.fromEnvironment('STRIPE_PK');

/// Both are opened on disk before the app starts, so `main` hands them in.
final walletProvider = Provider<Wallet>((ref) => throw UnimplementedError());

final languageProvider = Provider<LanguageChoice>(
  (ref) => throw UnimplementedError(),
);

final cardSheetProvider = Provider<CardSheet>(
  (ref) => const StripeCardSheet(_stripeKey),
);

final screenLightProvider = Provider<ScreenLight>(
  (ref) => const AppScreenLight(),
);

final exportShareProvider = Provider<ExportShare>(
  (ref) => const SystemExportShare(),
);

/// Goes up when a guest is deleted, so whatever still belongs to them is closed.
final guestGoneProvider = StateProvider<int>((ref) => 0);

final secretStoreProvider = Provider<SecretStore>((ref) => const SecureStore());

final guestStoreProvider = Provider<GuestStore>(
  (ref) => GuestStore(ref.watch(secretStoreProvider)),
);

final clockProvider = Provider<ServerClock>((ref) => ServerClock());

final apiProvider = Provider<Api>(
  (ref) => Api(
    base: Uri.parse(_apiUrl),
    session: Session(ref.watch(guestStoreProvider)),
    clock: ref.watch(clockProvider),
  ),
);

final socketOpenerProvider = Provider<SocketOpener>(
  (ref) =>
      (base, headers) => ChannelLiveSocket(SocketIoChannel(base, headers)),
);
