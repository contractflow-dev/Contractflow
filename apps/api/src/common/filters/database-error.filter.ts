import {
  BadRequestException,
  Catch,
  ConflictException,
  Logger,
  type ArgumentsHost,
  type HttpException,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { QueryFailedError } from 'typeorm';

/** What PostgreSQL reports with a failed statement. */
interface PostgresError {
  code?: string;
  constraint?: string;
  table?: string;
  detail?: string;
}

function postgresError(value: unknown): PostgresError {
  if (typeof value !== 'object' || value === null) return {};
  const field = (name: keyof PostgresError) => {
    const found = (value as Record<string, unknown>)[name];
    return typeof found === 'string' ? found : undefined;
  };
  return {
    code: field('code'),
    constraint: field('constraint'),
    table: field('table'),
    detail: field('detail'),
  };
}

/**
 * The client-facing error for a database rule the request broke, or null
 * when the failure isn't the caller's doing and stays a 500.
 *
 * Messages are fixed: constraint names, SQL and row values never reach the
 * client. Services that can say something more specific (such as "this
 * email is taken") catch the error themselves first.
 */
export function databaseErrorResponse(
  driverError: unknown,
): HttpException | null {
  const error = postgresError(driverError);
  switch (error.code) {
    case '23505': // unique_violation
      return new ConflictException(
        'This conflicts with an existing record. Refresh and try again.',
      );
    case '23503': // foreign_key_violation
      return error.detail?.includes('is still referenced')
        ? new ConflictException(
            'This is still in use elsewhere, so it can’t be removed.',
          )
        : new BadRequestException(
            'This refers to something that doesn’t exist or was removed.',
          );
    case '23001': // restrict_violation
    case 'P0001': // raise_exception: a trigger protecting a settled record
      return new ConflictException(
        'This record has changed and can no longer be edited this way. Refresh and try again.',
      );
    case '40001': // serialization_failure
    case '40P01': // deadlock_detected
    case '55P03': // lock_not_available
      return new ConflictException(
        'Someone else changed this at the same time. Try again.',
      );
    case '23502': // not_null_violation
    case '23514': // check_violation
    case '22001': // string_data_right_truncation
    case '22003': // numeric_value_out_of_range
    case '22007': // invalid_datetime_format
    case '22008': // datetime_field_overflow
    case '22P02': // invalid_text_representation
      return new BadRequestException('Some of the values aren’t valid.');
    default:
      return null;
  }
}

/**
 * Turns database rule violations into 400/409 answers instead of a generic
 * 500. Anything it doesn't recognise goes to Nest's default handling, which
 * logs it and answers 500.
 */
@Catch(QueryFailedError)
export class DatabaseErrorFilter extends BaseExceptionFilter {
  private readonly logger = new Logger(DatabaseErrorFilter.name);

  override catch(exception: QueryFailedError, host: ArgumentsHost): void {
    const response = databaseErrorResponse(exception.driverError);
    if (!response) {
      super.catch(exception, host);
      return;
    }
    // Server-side only: enough to find the rule, no values.
    const error = postgresError(exception.driverError);
    this.logger.warn(
      `Database rejected a request (${error.code}${
        error.constraint ? `, ${error.constraint}` : ''
      }${error.table ? ` on ${error.table}` : ''}); answered ${response.getStatus()}.`,
    );
    super.catch(response, host);
  }
}
