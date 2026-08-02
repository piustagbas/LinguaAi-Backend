import argparse
import os
import sys

def main():
    parser = argparse.ArgumentParser(description='Coqui TTS synthesis')
    parser.add_argument('--text', type=str, required=True, help='Text to synthesize')
    parser.add_argument('--model-dir', type=str, required=True, help='Path to the Coqui model directory')
    parser.add_argument('--output', type=str, required=True, help='Output audio file path')
    args = parser.parse_args()

    if not os.path.isdir(args.model_dir):
        print(f'Model directory not found: {args.model_dir}', file=sys.stderr)
        sys.exit(1)

    try:
        from TTS.api import TTS
    except ImportError:
        print('Coqui TTS is not installed. Run: pip install TTS', file=sys.stderr)
        sys.exit(1)

    model_path = os.path.join(args.model_dir, 'model.pth')
    config_path = os.path.join(args.model_dir, 'config.json')

    if os.path.isfile(model_path) and os.path.isfile(config_path):
        tts = TTS(model_path=model_path, config_path=config_path)
    else:
        tts = TTS(model_name='tts_models/en/ljspeech/tacotron2-DDC', progress_bar=False)

    tts.tts_to_file(text=args.text, file_path=args.output)
    print(f'Synthesized audio saved to {args.output}')

if __name__ == '__main__':
    main()
