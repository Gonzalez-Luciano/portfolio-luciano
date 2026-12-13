<?php

namespace App\Domain\Content;

/**
 * Marker for exceptions whose message was written in this codebase for the
 * editor and is safe to render in the admin. Anything not carrying this
 * marker (or one of the other curated types) is replaced by a generic message.
 */
interface EditorFacingException extends \Throwable {}
