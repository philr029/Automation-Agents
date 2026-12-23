<?php
/**
 * Contract helper: prints the signature the plugin would send, as JSON, so the platform's test suite
 * can check that PHP and TypeScript agree. Usage:
 *   php signer-cli.php <secret> <method> <path> <timestamp> <nonce> <body>
 */
define( 'PRAI_CONNECT_TESTING', true );
require __DIR__ . '/../pr-ai-connect-core/includes/class-prai-connect-signer.php';
list( , $secret, $method, $path, $timestamp, $nonce, $body ) = array_pad( $argv, 7, '' );
echo json_encode(
	array(
		'canonical' => PRAI_Connect_Signer::canonical( $method, $path, $timestamp, $nonce, $body ),
		'signature' => PRAI_Connect_Signer::sign( $secret, $method, $path, $timestamp, $nonce, $body ),
		'headers'   => PRAI_Connect_Signer::headers( 'pk_test', $secret, $method, $path, $body ),
	)
);
