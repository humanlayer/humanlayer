import { Schema } from 'effect'

// A Model or props field whose value has no Schema of its own (a row type declared as an interface, a callback): carried, never encoded.
export const opaque = <A>() => Schema.declare((_: unknown): _ is A => true)
