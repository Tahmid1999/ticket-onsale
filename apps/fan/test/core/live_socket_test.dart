import 'dart:io';

import 'package:fan/core/live_socket.dart';
import 'package:fan/core/socket_io_channel.dart';
import 'package:flutter_test/flutter_test.dart';

class FakeChannel implements SocketChannel {
  final handlers = <String, void Function(Object?)>{};
  final sent = <(String, Object)>[];
  var disposed = false;

  @override
  bool connected = false;

  @override
  void on(String event, void Function(Object? data) handler) =>
      handlers[event] = handler;

  @override
  void emit(String event, Object data) => sent.add((event, data));

  @override
  void connect() {}

  @override
  void dispose() => disposed = true;

  void open() {
    connected = true;
    handlers['connect']!(null);
  }
}

void main() {
  late FakeChannel channel;
  late ChannelLiveSocket socket;
  late List<LiveEvent> events;

  setUp(() {
    channel = FakeChannel();
    socket = ChannelLiveSocket(channel);
    events = [];
    socket.events.listen(events.add);
  });

  test('watches once connected, and again after every reconnect', () {
    socket.watch('show');
    expect(channel.sent, isEmpty);

    channel.open();
    channel.open();

    expect(channel.sent.map((s) => s.$1), ['watch', 'watch']);
    expect(channel.sent.last.$2, {'showId': 'show'});
    // Each one asks the listeners to reload what they missed.
    expect(events.whereType<LiveConnected>(), hasLength(2));
  });

  test('watches at once on an open socket', () {
    channel.open();
    socket.watch('show');

    expect(channel.sent, hasLength(1));
    expect(events.single, isA<LiveConnected>());
  });

  test('turns messages into events', () {
    channel.handlers['seats']!({
      'showId': 'show',
      'from': 1,
      'v': 2,
      'changed': [
        ['s1', 'held'],
      ],
    });
    channel.handlers['queue']!({'position': 5, 'etaSec': 1});
    channel.handlers['admitted']!({'pass': 'p'});

    expect((events[0] as LiveSeats).message.changed.keys, ['s1']);
    expect((events[1] as LiveQueuePlace).position, 5);
    expect((events[2] as LiveAdmitted).pass, 'p');
  });

  test('drops a message it cannot read', () {
    channel.handlers['seats']!('nonsense');
    channel.handlers['queue']!({'position': 'first'});

    expect(events, isEmpty);
  });

  test('closes the channel', () {
    socket.dispose();

    expect(channel.disposed, isTrue);
  });

  test('sends the guest cookie in the handshake', () async {
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    addTearDown(() => server.close(force: true));
    final first = server.first;

    final real = SocketIoChannel(Uri.parse('http://127.0.0.1:${server.port}'), {
      'cookie': 'to_fan=abc',
    })..connect();
    addTearDown(real.dispose);
    final request = await first;

    expect(request.uri.path, '/socket.io/');
    expect(request.headers.value('cookie'), 'to_fan=abc');
  });
}
