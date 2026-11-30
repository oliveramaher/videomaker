import {Config} from '@remotion/cli/config';

// Remotion's default (80) visibly softens small UI text before H.264 compresses it again.
Config.setJpegQuality(100);
