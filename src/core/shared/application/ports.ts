/**
 * Tells the current time. A port, so decisions that depend on time can be tested at any moment.
 */
export type Clock = () => Date;

/**
 * Runs work so that everything it writes is kept together, or nothing is when it throws.
 */
export interface UnitOfWork {
	run<Value>(work: () => Value): Value;
}
