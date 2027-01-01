/// Why an API call gave no result.
sealed class ApiFailure implements Exception {
  const ApiFailure();
}

/// The request or its answer was lost. It may still have reached the server.
class NetworkFailure extends ApiFailure {
  const NetworkFailure(this.cause);

  final Object cause;

  @override
  String toString() => 'NetworkFailure($cause)';
}

/// The `error` codes of the endpoints a fan uses. Anything else, such as a plain 401
/// or a proxy's error page, is [other] and told apart by its status.
enum ApiCode {
  badSeats('bad_seats'),
  tooMany('too_many'),
  taken('taken'),
  activeHold('active_hold'),
  salesClosed('sales_closed'),
  raceShow('race_show'),
  paying('paying'),
  notActive('not_active'),
  expired('expired'),
  tooManyCheckouts('too_many_checkouts'),
  showEnded('show_ended'),
  showRequired('show_required'),
  other('');

  const ApiCode(this.wire);

  final String wire;

  static ApiCode parse(Object? wire) =>
      values.firstWhere((c) => c.wire == wire, orElse: () => other);
}

class ApiError extends ApiFailure {
  const ApiError(
    this.status, {
    this.code = ApiCode.other,
    this.seatIds = const [],
    this.holdId,
  });

  final int status;
  final ApiCode code;

  /// With [ApiCode.taken], the seats someone else has.
  final List<String> seatIds;

  /// With [ApiCode.activeHold], the hold this fan already has.
  final String? holdId;

  @override
  String toString() => 'ApiError($status, ${code.name})';
}
