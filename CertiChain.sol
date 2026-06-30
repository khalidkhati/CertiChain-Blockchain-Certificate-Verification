// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title CertiChain
 * @notice A simple smart contract for registering and verifying certificate hashes.
 * @dev The complete certificate file is not stored on-chain. Only its hash and basic data are stored.
 */
contract CertiChain {
    address public owner;
    uint256 public registrationFee = 0.001 ether;
    uint256 public verificationFee = 0.0001 ether;

    enum CertificateStatus {
        Valid,
        Revoked
    }

    struct Certificate {
        string certificateId;
        bytes32 documentHash;
        string studentName;
        string courseName;
        string institutionName;
        uint256 issueDate;
        address issuer;
        CertificateStatus status;
        uint256 registeredAt;
        bool exists;
    }

    mapping(address => bool) public authorizedIssuers;
    mapping(bytes32 => Certificate) private certificates;
    mapping(bytes32 => bytes32) private certificateKeyByHash;

    event OwnershipTransferred(address indexed oldOwner, address indexed newOwner);
    event IssuerAuthorizationChanged(address indexed issuer, bool authorized);
    event CertificateRegistered(
        string certificateId,
        bytes32 indexed certificateKey,
        bytes32 indexed documentHash,
        address indexed issuer
    );
    event CertificateRevoked(string certificateId, address indexed revokedBy);
    event VerificationFeePaid(string certificateId, address indexed payer, uint256 amount);
    event FeesUpdated(uint256 registrationFee, uint256 verificationFee);
    event FundsWithdrawn(address indexed receiver, uint256 amount);

    modifier onlyOwner() {
        require(msg.sender == owner, "Only the contract owner can do this");
        _;
    }

    modifier onlyAuthorizedIssuer() {
        require(authorizedIssuers[msg.sender], "Not an authorized issuer");
        _;
    }

    constructor() {
        owner = msg.sender;
        authorizedIssuers[msg.sender] = true;

        emit OwnershipTransferred(address(0), msg.sender);
        emit IssuerAuthorizationChanged(msg.sender, true);
    }

    function addIssuer(address issuer) external onlyOwner {
        require(issuer != address(0), "Invalid issuer address");
        require(!authorizedIssuers[issuer], "Issuer is already authorized");

        authorizedIssuers[issuer] = true;
        emit IssuerAuthorizationChanged(issuer, true);
    }

    function removeIssuer(address issuer) external onlyOwner {
        require(issuer != owner, "Owner cannot be removed as issuer");
        require(authorizedIssuers[issuer], "Issuer is not authorized");

        authorizedIssuers[issuer] = false;
        emit IssuerAuthorizationChanged(issuer, false);
    }

    function setFees(uint256 newRegistrationFee, uint256 newVerificationFee) external onlyOwner {
        registrationFee = newRegistrationFee;
        verificationFee = newVerificationFee;

        emit FeesUpdated(newRegistrationFee, newVerificationFee);
    }

    function registerCertificate(
        string calldata certificateId,
        bytes32 documentHash,
        string calldata studentName,
        string calldata courseName,
        string calldata institutionName,
        uint256 issueDate
    ) external payable onlyAuthorizedIssuer {
        require(msg.value == registrationFee, "Incorrect registration fee");
        require(bytes(certificateId).length > 0, "Certificate ID is required");
        require(documentHash != bytes32(0), "Document hash is required");
        require(bytes(studentName).length > 0, "Student name is required");
        require(bytes(institutionName).length > 0, "Institution name is required");
        require(issueDate > 0, "Issue date is required");

        bytes32 certificateKey = keccak256(bytes(certificateId));
        require(!certificates[certificateKey].exists, "Certificate ID already exists");
        require(certificateKeyByHash[documentHash] == bytes32(0), "Document hash already registered");

        certificates[certificateKey] = Certificate({
            certificateId: certificateId,
            documentHash: documentHash,
            studentName: studentName,
            courseName: courseName,
            institutionName: institutionName,
            issueDate: issueDate,
            issuer: msg.sender,
            status: CertificateStatus.Valid,
            registeredAt: block.timestamp,
            exists: true
        });

        certificateKeyByHash[documentHash] = certificateKey;

        emit CertificateRegistered(certificateId, certificateKey, documentHash, msg.sender);
    }

    function revokeCertificate(string calldata certificateId) external {
        bytes32 certificateKey = keccak256(bytes(certificateId));
        Certificate storage certificate = certificates[certificateKey];

        require(certificate.exists, "Certificate not found");
        require(
            msg.sender == certificate.issuer || msg.sender == owner,
            "Only the original issuer or owner can revoke"
        );
        require(certificate.status == CertificateStatus.Valid, "Certificate is already revoked");

        certificate.status = CertificateStatus.Revoked;
        emit CertificateRevoked(certificateId, msg.sender);
    }

    function payVerificationFee(string calldata certificateId) external payable {
        require(msg.value == verificationFee, "Incorrect verification fee");
        require(bytes(certificateId).length > 0, "Certificate ID is required");

        emit VerificationFeePaid(certificateId, msg.sender, msg.value);
    }

    function checkCertificate(
        string calldata certificateId,
        bytes32 uploadedDocumentHash
    ) external view returns (string memory result) {
        bytes32 certificateKey = keccak256(bytes(certificateId));
        Certificate storage certificate = certificates[certificateKey];

        if (!certificate.exists) {
            return "Not Found";
        }

        if (certificate.status == CertificateStatus.Revoked) {
            return "Revoked";
        }

        if (certificate.documentHash != uploadedDocumentHash) {
            return "Invalid";
        }

        return "Valid";
    }

    function getCertificate(
        string calldata certificateId
    ) external view returns (
        bytes32 documentHash,
        string memory studentName,
        string memory courseName,
        string memory institutionName,
        uint256 issueDate,
        address issuer,
        CertificateStatus status,
        uint256 registeredAt
    ) {
        bytes32 certificateKey = keccak256(bytes(certificateId));
        Certificate storage certificate = certificates[certificateKey];

        require(certificate.exists, "Certificate not found");

        return (
            certificate.documentHash,
            certificate.studentName,
            certificate.courseName,
            certificate.institutionName,
            certificate.issueDate,
            certificate.issuer,
            certificate.status,
            certificate.registeredAt
        );
    }

    function findCertificateIdByHash(
        bytes32 documentHash
    ) external view returns (string memory certificateId) {
        bytes32 certificateKey = certificateKeyByHash[documentHash];
        require(certificateKey != bytes32(0), "Document hash not found");
        return certificates[certificateKey].certificateId;
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "Invalid new owner address");

        address oldOwner = owner;
        owner = newOwner;
        authorizedIssuers[newOwner] = true;

        emit OwnershipTransferred(oldOwner, newOwner);
        emit IssuerAuthorizationChanged(newOwner, true);
    }

    function withdrawFunds(address payable receiver) external onlyOwner {
        require(receiver != address(0), "Invalid receiver address");

        uint256 amount = address(this).balance;
        require(amount > 0, "No funds available");

        (bool success, ) = receiver.call{value: amount}("");
        require(success, "Withdrawal failed");

        emit FundsWithdrawn(receiver, amount);
    }

    function contractBalance() external view returns (uint256) {
        return address(this).balance;
    }
}
