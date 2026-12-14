export class WhySlowError extends Error {
  readonly code: string;

  constructor(message: string, code = "WHYSLOW_ERROR") {
    super(message);
    this.name = "WhySlowError";
    this.code = code;
  }
}

export class HistoryError extends WhySlowError {
  constructor(message: string) {
    super(message, "HISTORY_ERROR");
    this.name = "HistoryError";
  }
}

export class DetectError extends WhySlowError {
  constructor(message: string) {
    super(message, "DETECT_ERROR");
    this.name = "DetectError";
  }
}
