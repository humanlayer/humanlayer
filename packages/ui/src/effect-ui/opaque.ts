import { Schema } from 'effect'

// Opaque values are often DOM nodes and editors: compare those by reference (see the module).
import './compare-by-reference'

// A Model or props field whose value has no Schema of its own (a row type declared as an interface, a callback): carried, never encoded.
export const opaque = <A>() => Schema.declare((_: unknown): _ is A => true)
