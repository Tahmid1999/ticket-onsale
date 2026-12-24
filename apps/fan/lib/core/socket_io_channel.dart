import 'package:socket_io_client/socket_io_client.dart' as io;

import 'live_socket.dart';

class SocketIoChannel implements SocketChannel {
  /// The API reads the fan from the cookie at the handshake, so [headers] must come
  /// from a session that already has one.
  SocketIoChannel(Uri base, Map<String, String> headers)
    : _socket = io.io(
        base.resolve('/live').toString(),
        io.OptionBuilder()
            // Extra headers only reach the server over the websocket transport.
            .setTransports(['websocket'])
            .setExtraHeaders(headers)
            .disableAutoConnect()
            .enableForceNew()
            .build(),
      );

  final io.Socket _socket;

  @override
  bool get connected => _socket.connected;

  @override
  void on(String event, void Function(Object? data) handler) =>
      _socket.on(event, handler);

  @override
  void emit(String event, Object data) => _socket.emit(event, data);

  @override
  void connect() => _socket.connect();

  @override
  void dispose() => _socket.dispose();
}
