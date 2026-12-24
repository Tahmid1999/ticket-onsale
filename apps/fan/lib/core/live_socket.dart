import 'dart:async';

import 'models.dart';

sealed class LiveEvent {
  const LiveEvent();
}

/// The show has just been (re)watched. Anything sent before this was missed, so the
/// seat map has to be loaded again.
class LiveConnected extends LiveEvent {
  const LiveConnected();
}

class LiveSeats extends LiveEvent {
  const LiveSeats(this.message);

  final SeatsMessage message;
}

class LiveQueuePlace extends LiveEvent {
  const LiveQueuePlace(this.position, this.etaSec);

  /// 1 is the front of the line.
  final int position;
  final int etaSec;
}

class LiveAdmitted extends LiveEvent {
  const LiveAdmitted(this.pass);

  final String pass;
}

abstract interface class LiveSocket {
  Stream<LiveEvent> get events;
  void watch(String showId);
  void dispose();
}

/// The few things used from a Socket.IO client, so the rules above it can be tested.
abstract interface class SocketChannel {
  bool get connected;
  void on(String event, void Function(Object? data) handler);
  void emit(String event, Object data);
  void connect();
  void dispose();
}

class ChannelLiveSocket implements LiveSocket {
  ChannelLiveSocket(this._channel) {
    _channel
      ..on('connect', (_) => _watched.forEach(_send))
      ..on('seats', _read((j) => LiveSeats(SeatsMessage.fromJson(j))))
      ..on(
        'queue',
        _read((j) => LiveQueuePlace(j['position'] as int, j['etaSec'] as int)),
      )
      ..on('admitted', _read((j) => LiveAdmitted(j['pass'] as String)))
      ..connect();
  }

  final SocketChannel _channel;
  final _watched = <String>{};
  final _events = StreamController<LiveEvent>.broadcast(sync: true);

  @override
  Stream<LiveEvent> get events => _events.stream;

  @override
  void watch(String showId) {
    _watched.add(showId);
    if (_channel.connected) _send(showId);
  }

  // Rooms belong to a connection, so every reconnect has to ask to watch again.
  void _send(String showId) {
    _channel.emit('watch', {'showId': showId});
    _events.add(const LiveConnected());
  }

  void Function(Object?) _read(LiveEvent Function(Json json) parse) => (data) {
    final LiveEvent event;
    try {
      event = parse(Map<String, dynamic>.from(data as Map));
    } on TypeError {
      return;
    } on ArgumentError {
      return;
    }
    if (!_events.isClosed) _events.add(event);
  };

  @override
  void dispose() {
    _channel.dispose();
    _events.close();
  }
}
