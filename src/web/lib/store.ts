/**
 * What the app keeps on this device so it can be used without signal: the last views the server answered and what is
 * waiting to be sent. Everything is kept under a name; what comes back is unchecked, and whoever reads it checks it
 * against the contract, since an older version of the app may have written it.
 *
 * A browser may refuse to keep anything (private windows do). Then nothing is kept and nothing is found: the app works
 * as it does with signal, and only that.
 */

const databaseName = "amigastos";
const storeName = "kept";

let opening: Promise<IDBDatabase | undefined> | undefined;

/**
 * Open the device's database, once.
 *
 * @returns The database, or undefined where the browser keeps none.
 */
async function database(): Promise<IDBDatabase | undefined> {
	opening ??= new Promise(function open(resolve) {
		try {
			const request = indexedDB.open(databaseName, 1);

			request.addEventListener("upgradeneeded", function create() {
				request.result.createObjectStore(storeName);
			});

			request.addEventListener("success", function opened() {
				resolve(request.result);
			});

			request.addEventListener("error", function refused() {
				resolve(undefined);
			});

			request.addEventListener("blocked", function blocked() {
				resolve(undefined);
			});
		} catch {
			resolve(undefined);
		}
	});

	return opening;
}

/**
 * Run one request against the store and wait for it.
 *
 * @param mode - Whether it reads or writes.
 * @param ask - Makes the request.
 * @returns What the request found, or undefined when nothing is kept or it failed.
 */
async function run(mode: IDBTransactionMode, ask: (store: IDBObjectStore) => IDBRequest): Promise<unknown> {
	const opened = await database();

	if (!opened) {
		return undefined;
	}

	return new Promise(function settle(resolve) {
		try {
			const transaction = opened.transaction(storeName, mode);
			const request = ask(transaction.objectStore(storeName));

			transaction.addEventListener("complete", function done() {
				const found: unknown = request.result;

				resolve(found);
			});

			transaction.addEventListener("error", function failed() {
				resolve(undefined);
			});

			transaction.addEventListener("abort", function aborted() {
				resolve(undefined);
			});
		} catch {
			resolve(undefined);
		}
	});
}

/**
 * Keep a value on this device.
 *
 * @param name - What it is kept under.
 * @param value - The value: plain data, as the server answers it.
 */
export async function keep(name: string, value: unknown): Promise<void> {
	await run("readwrite", function put(store) {
		return store.put(value, name);
	});
}

/**
 * What is kept under a name.
 *
 * @param name - The name.
 * @returns The value, unchecked, or undefined when nothing is kept there.
 */
export async function kept(name: string): Promise<unknown> {
	return run("readonly", function get(store) {
		return store.get(name);
	});
}

/**
 * Stop keeping what is under a name.
 *
 * @param name - The name.
 */
export async function discard(name: string): Promise<void> {
	await run("readwrite", function remove(store) {
		return store.delete(name);
	});
}

/**
 * Stop keeping everything but what a rule spares, in one step: nothing can be kept or read halfway through it.
 *
 * @param spared - Says whether what is under a name stays.
 */
export async function discardUnless(spared: (name: string) => boolean): Promise<void> {
	await run("readwrite", function sweep(store) {
		const request = store.openKeyCursor();

		request.addEventListener("success", function visit() {
			const cursor = request.result;

			if (!cursor) {
				return;
			}

			if (typeof cursor.key !== "string" || !spared(cursor.key)) {
				store.delete(cursor.key);
			}

			cursor.continue();
		});

		return request;
	});
}

const outboxPrefix = "outbox:";

/**
 * The names things are kept under. Whatever belongs to a person carries their account in its name, so what one person
 * left on a device is never read for another.
 */
export const keptNames = {
	/**
	 * The account this device last signed in as.
	 */
	account: "account",
	/**
	 * A person's list of groups as last seen.
	 *
	 * @param accountId - The person.
	 * @returns The name it is kept under.
	 */
	groups(accountId: string): string {
		return `groups:${accountId}`;
	},
	/**
	 * A group as a person last saw it.
	 *
	 * @param accountId - The person.
	 * @param groupId - The group.
	 * @returns The name it is kept under.
	 */
	group(accountId: string, groupId: string): string {
		return `group:${accountId}:${groupId}`;
	},
	/**
	 * What a person wrote and is waiting to be sent.
	 *
	 * @param accountId - The person.
	 * @returns The name it is kept under.
	 */
	outbox(accountId: string): string {
		return outboxPrefix + accountId;
	},
} as const;

/**
 * Whether a name holds what somebody wrote and is waiting to be sent.
 *
 * @param name - The name.
 * @returns True for anybody's waiting entries.
 */
export function isOutboxName(name: string): boolean {
	return name.startsWith(outboxPrefix);
}
